package main

import rego.v1

change(type, actions) := {
	"address": sprintf("module.x.%s.this", [type]),
	"mode": "managed",
	"type": type,
	"change": {"actions": actions},
}

plan(changes, protection) := {
	"resource_changes": changes,
	"variables": {"protection": {"value": protection}},
}

test_bucket_delete_denied if {
	count(deny) == 1 with input as plan([change("cloudflare_r2_bucket", ["delete"])], "standard")
}

test_bucket_replace_denied if {
	count(deny) == 1 with input as plan([change("cloudflare_r2_bucket", ["delete", "create"])], "standard")
}

test_unknown_type_delete_denied if {
	count(deny) == 1 with input as plan([change("neon_project", ["delete"])], "standard")
}

test_token_replace_allowed if {
	count(deny) == 0 with input as plan([change("cloudflare_account_token", ["create", "delete"])], "standard")
}

test_bucket_update_allowed if {
	count(deny) == 0 with input as plan([change("cloudflare_r2_bucket", ["update"])], "production")
}

test_forget_allowed if {
	count(deny) == 0 with input as plan([change("cloudflare_r2_bucket", ["forget"])], "production")
}

test_data_source_ignored if {
	count(deny) == 0 with input as plan(
		[object.union(change("neon_project", ["delete"]), {"mode": "data"})],
		"production",
	)
}

test_production_mass_delete_denied if {
	changes := [
		change("cloudflare_dns_record", ["delete"]),
		change("cloudflare_dns_record", ["delete"]),
		change("cloudflare_dns_record", ["no-op"]),
	]
	count(deny) == 1 with input as plan(changes, "production")
}

test_production_variable_mass_delete_denied if {
	changes := [
		change("github_actions_environment_variable", ["delete"]),
		change("github_actions_environment_variable", ["delete"]),
		change("github_actions_environment_variable", ["delete"]),
	]
	count(deny) == 1 with input as plan(changes, "production")
}

test_production_mass_replace_allowed if {
	changes := [
		change("cloudflare_workers_custom_domain", ["delete", "create"]),
		change("cloudflare_workers_custom_domain", ["delete", "create"]),
		change("cloudflare_workers_custom_domain", ["create", "delete"]),
	]
	count(deny) == 0 with input as plan(changes, "production")
}

test_production_mass_replace_of_stateful_denied if {
	changes := [
		change("cloudflare_r2_bucket", ["delete", "create"]),
		change("cloudflare_r2_bucket", ["delete", "create"]),
	]
	count(deny) == 1 with input as plan(changes, "production")
}

test_standard_mass_delete_allowed if {
	changes := [
		change("cloudflare_dns_record", ["delete"]),
		change("cloudflare_dns_record", ["delete"]),
		change("cloudflare_dns_record", ["no-op"]),
	]
	count(deny) == 0 with input as plan(changes, "standard")
}

at(address, type, actions) := {
	"address": address,
	"mode": "managed",
	"type": type,
	"change": {"actions": actions},
}

drill_plan(changes) := object.union(plan(changes, "production"), {"restore_drill": true})

drill_copy_destroyed := [
	at("planetscale_postgres_branch.drill[0]", "planetscale_postgres_branch", ["delete"]),
	at("planetscale_postgres_branch_role.drill_read[0]", "planetscale_postgres_branch_role", ["delete"]),
]

test_restore_drill_deletes_its_copy if {
	count(deny) == 0 with input as drill_plan(drill_copy_destroyed)
}

test_restore_drill_replaces_its_copy if {
	count(deny) == 0 with input as drill_plan([at(
		"planetscale_postgres_branch.drill[0]",
		"planetscale_postgres_branch",
		["delete", "create"],
	)])
}

test_drill_addresses_outside_the_drill_denied if {
	count(deny) == 2 with input as plan(drill_copy_destroyed, "production")
}

test_restore_drill_never_deletes_production_branch if {
	production := [
		at("module.database.planetscale_postgres_branch.production[0]", "planetscale_postgres_branch", ["delete"]),
		at("module.database.planetscale_postgres_branch_role.app", "planetscale_postgres_branch_role", ["delete"]),
	]
	count(deny) == 2 with input as drill_plan(production)
}

test_production_branch_delete_denied if {
	count(deny) == 1 with input as plan(
		[at("module.database.planetscale_postgres_branch.production[0]", "planetscale_postgres_branch", ["delete"])],
		"production",
	)
}

importing(type, actions) := object.union(change(type, actions), {"change": {"actions": actions, "importing": {"id": "kept"}}})

test_import_in_place_allowed if {
	changes := [
		importing("cloudflare_account_token", ["no-op"]),
		importing("cloudflare_account_token", ["update"]),
	]
	count(deny) == 0 with input as plan(changes, "production")
}

test_import_replace_denied_even_for_deletable_type if {
	count(deny) == 1 with input as plan([importing("cloudflare_account_token", ["delete", "create"])], "standard")
}

test_missing_protection_defaults_to_production_mass_delete_denied if {
	changes := [
		change("cloudflare_dns_record", ["delete"]),
		change("cloudflare_dns_record", ["delete"]),
		change("cloudflare_dns_record", ["no-op"]),
	]
	count(deny) == 1 with input as {"resource_changes": changes}
}

test_fleet_legacy_state_can_be_forgotten if {
	addresses := [
		["terraform_data.shared_data_version[\"SHARED_DATA_BUCKET\"]", "terraform_data"],
		["terraform_data.shared_data_version[\"SHARED_DATA_ENDPOINT\"]", "terraform_data"],
	]
	changes := [at(entry[0], entry[1], ["forget"]) | some entry in addresses]
	count(deny) == 0 with input as plan(changes, "production")
}

test_fleet_version_marker_mass_delete_denied if {
	changes := [
		at("terraform_data.shared_data_version[\"SHARED_DATA_BUCKET\"]", "terraform_data", ["delete"]),
		at("terraform_data.shared_data_version[\"SHARED_DATA_ENDPOINT\"]", "terraform_data", ["delete"]),
	]
	count(deny) == 1 with input as plan(changes, "production")
}

environment_value(kind, name, actions) := at(
	sprintf("module.secrets.github_actions_environment_%s.managed[%q]", [kind, name]),
	sprintf("github_actions_environment_%s", [kind]),
	actions,
)

kept_variables := ["API_URL", "HYPERDRIVE_ID", "S3_BUCKET", "S3_ENDPOINT", "S3_REGION", "VITE_API_URL"]

retired_variables := [
	"OBSERVABILITY_COLLECTOR_URL", "OBSERVABILITY_COLLECTOR_USER", "OBSERVABILITY_LOGS_URL",
	"OBSERVABILITY_METRICS_URL", "OBS_LOKI_URL", "OBS_LOKI_USER", "OBS_PROMETHEUS_URL",
	"OBS_PROMETHEUS_USER", "OBS_TEMPO_URL", "OBS_TEMPO_USER",
]

test_retired_observability_settings_delete_allowed if {
	changes := array.concat(
		array.concat(
			[environment_value("variable", name, ["delete"]) | some name in retired_variables],
			[environment_value("variable", name, ["no-op"]) | some name in kept_variables],
		),
		[
			environment_value("secret", "OBSERVABILITY_COLLECTOR_TOKEN", ["delete"]),
			environment_value("secret", "OBS_TEMPO_TOKEN", ["delete"]),
			environment_value("secret", "DATABASE_URL", ["no-op"]),
		],
	)
	count(deny) == 0 with input as plan(changes, "production")
}

test_kept_variables_mass_delete_still_denied if {
	changes := array.concat(
		[environment_value("variable", name, ["delete"]) | some name in retired_variables],
		[environment_value("variable", name, ["delete"]) | some name in kept_variables],
	)
	count(deny) == 1 with input as plan(changes, "production")
}

test_readonly_database_url_is_not_retired if {
	changes := [
		environment_value("secret", "OBS_READONLY_DATABASE_URL", ["delete"]),
		environment_value("secret", "DATABASE_URL", ["delete"]),
	]
	count(deny) == 1 with input as plan(changes, "production")
}

load_test_plan(changes) := object.union(plan(changes, "production"), {"m3_load_test": true})

load_test_copy_destroyed := [
	at("planetscale_postgres_branch.load_test[0]", "planetscale_postgres_branch", ["delete"]),
	at("planetscale_postgres_branch_role.load_test_migrate[0]", "planetscale_postgres_branch_role", ["delete"]),
	at("planetscale_postgres_branch_role.load_test_app[0]", "planetscale_postgres_branch_role", ["delete"]),
	at("planetscale_postgres_branch_role.load_test_delivery[0]", "planetscale_postgres_branch_role", ["delete"]),
	at("planetscale_postgres_branch_role.load_test_runtime[0]", "planetscale_postgres_branch_role", ["delete"]),
	at("planetscale_postgres_branch_role.load_test_obs_read[0]", "planetscale_postgres_branch_role", ["delete"]),
	at("module.object_store[0].cloudflare_r2_bucket.objects", "cloudflare_r2_bucket", ["delete"]),
	at("cloudflare_workers_custom_domain.load_test[0]", "cloudflare_workers_custom_domain", ["delete"]),
]

test_m3_load_test_deletes_its_copy if {
	count(deny) == 0 with input as load_test_plan(load_test_copy_destroyed)
}

test_m3_load_test_replaces_its_branch if {
	count(deny) == 0 with input as load_test_plan([at(
		"planetscale_postgres_branch.load_test[0]",
		"planetscale_postgres_branch",
		["delete", "create"],
	)])
}

test_m3_load_test_addresses_outside_flag_denied if {
	count(deny) == 8 with input as plan(load_test_copy_destroyed, "production")
}

test_m3_load_test_never_deletes_production_resources if {
	production := [
		at("module.database.planetscale_postgres_branch.production[0]", "planetscale_postgres_branch", ["delete"]),
		at("module.database.planetscale_postgres_backup_policy.production_daily", "planetscale_postgres_backup_policy", ["delete"]),
		at("module.object_store.cloudflare_r2_bucket.objects", "cloudflare_r2_bucket", ["delete"]),
		at("module.edge.cloudflare_workers_custom_domain.this[\"api\"]", "cloudflare_workers_custom_domain", ["delete"]),
		at("module.edge.cloudflare_workers_custom_domain.this[\"web\"]", "cloudflare_workers_custom_domain", ["delete"]),
	]
	count(deny) == 4 with input as load_test_plan(production)
}

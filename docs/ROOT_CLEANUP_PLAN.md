# Root tooling

Keep repository entry points and files discovered by exact name at the root.
Put workspace data with its owner. Check consumers, CI inputs and generated
files whenever a path changes.

## Where to make changes

- Edit workspaces, the dependency catalog, Knip and Syncpack in
  [the root manifest](../package.json). Use released dependencies without local
  patches.
- Edit aliases through workspace manifests and exports. Run `bun run cache:sync`
  to regenerate the root TypeScript project, platform and product projects,
  Biome slices and workspace cache edges. Root source globs pick up new files
  without enumerating tracked files. Keep compiler policy in the base config.
- Edit [Biome rules](../biome.json) at the root. The shared cache slice and
  [tool definitions](../platform/build/workspace-cli-harness/workspace-tools.json)
  belong to the workspace CLI. The [release ledger](../product/developer-tools/release-gate-harness/factory-hardening.json)
  belongs to the release gate.
- Use `bun run tools --help` or `bun run tools --list`. The top-level app
  [assembles the commands](../apps/tools.ts). The remaining mise
  tasks cover package checks, CI contracts, PR verification and release verification.
- [Lingui](../lingui.config.ts) supplies extraction, compilation and Solid macro
  settings for Vite and Bun tests.
- Keep Markdown in docs or context specs. The naming check recognizes project
  documents, package readmes and licenses, skill definitions and GitHub templates.
  The separate agent text check still enforces the allowlist and byte budgets.

## Upgrading a checkout with patched dependencies

Once, stop local tasks and move the root `node_modules` to a fresh backup
outside the checkout. Then run `bun install --frozen-lockfile`. Bun can reuse
patched files at unchanged versions. Even a forced install can leave unused
Oxlint binaries that count against the package size budget. Fresh checkouts
can follow the [usual setup](AGENT.md).

## Tool choices

Bun runs installs, tests and type-aware Solid lint. The pinned version reads
[the existing lint rules](../oxlint.config.mts) without a standalone Oxlint
installation. In the migration comparison, both runners reported the same 11
diagnostics over 293 distinct targets. Package checks now include whole
workspaces named in the Solid scope.

Keep native TypeScript for batch checks and incremental builds. Both compilers
passed the 433 workspace projects in the trial, but Bun did not write the
requested build info file. Keep Biome for formatting, imports and Grit rules.
The Bun formatter trial changed 710 files in a copy of the checkout.

Before merging changes to protected lint or compiler policy, follow the
independent digest review in [the contribution guide](../CONTRIBUTING.md).

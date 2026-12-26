# Root tooling

Keep repository entry points and files discovered by exact name at the root.
Put workspace data with its owner. Check consumers, CI inputs and generated
files whenever a path changes.

## Where to make changes

- Edit workspaces, the dependency catalog, Knip and Syncpack in
  [the root manifest](../package.json). Use released dependencies without local
  patches.
- Edit aliases through workspace manifests and exports. Run `bun run cache:sync`
  to regenerate TypeScript projects, Biome slices and workspace cache edges.
  Keep compiler policy in the base config.
- Edit [Biome rules](../biome.json) at the root. The shared cache slice and
  [tool definitions](../platform/build/workspace-cli-harness/workspace-tools.json)
  belong to the workspace CLI. The [release ledger](../product/developer-tools/release-gate-harness/factory-hardening.json)
  belongs to the release gate.
- Use `bun run tools --list` to see [app commands](../apps/tools.ts). Mise
  tasks cover package checks, CI contracts, PR checks and release verification.
- Put shared tasks in [Turbo](../turbo.json) and package-only spec partitions
  in their owner’s `turbo.json`. Keep each part’s input fingerprint and report
  directory separate. The workspace CLI owns the generated Turbo host and
  browser fingerprints.
- [Lingui](../apps/lingui.config.ts) supplies extraction, compilation and Solid macro
  settings for Vite and Bun tests. Run `bun run i18n:compile`. Mise sets the
  config path for direct Lingui commands. Outside mise, pass
  `--config apps/lingui.config.ts` from the repository root.
- Keep Markdown in docs or context specs. The contribution guide, security
  policy and notices live here in `docs/`. Run `bun run lint:naming` and check
  the agent text limits before moving public documents.

## Upgrading a checkout with patched dependencies

Once, stop local tasks and move the root `node_modules` to a fresh backup
outside the checkout. Then run `bun install --frozen-lockfile`. Bun can reuse
patched files at unchanged versions. Even a forced install can leave unused
Oxlint binaries that count against the package size budget. Fresh checkouts
can follow the [usual setup](AGENT.md).

## Tool choices

Bun runs installs, tests and type-aware Solid lint. The pinned version reads
[the existing lint rules](../oxlint.config.mts) without a standalone Oxlint
installation. Package checks include whole workspaces in the Solid scope.

Native TypeScript handles batch checks and incremental builds. The pinned
Bun passed all 433 projects but did not write the requested build info file.
Biome handles formatting, imports and Grit rules.

Before merging changes to protected lint or compiler policy, follow the
independent digest review in [the contribution guide](CONTRIBUTING.md).

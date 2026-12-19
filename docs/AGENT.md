# Local agent guide

## Setup

From the root use the Bun and ast-grep pins in mise.toml, Git and ripgrep on PATH.
Use `bun install --frozen-lockfile` for a normally configured workspace. The postinstall generates artifacts. For a fresh disposable development checkout without product identity, use the following sequence. The fixture command writes the ignored identity file. Keep an existing identity.

```sh
bun install --frozen-lockfile --ignore-scripts
test -f libs/product-identity/product-identity.json || PRODUCT_IDENTITY_MODE=fixture bun libs/tools-harness-ts/scripts/materialize-product-identity.ts --development
bun libs/tools-harness-ts/scripts/generate-brand-artifacts.ts
bun run task:tokens:generate
bun run task:i18n:compile
bun agent doctor
```

This provisions local tooling checks. Use normal generation for the app and release suite. No new install scripts, global hooks, API keys or MCP setup are needed. Use `bun run --silent agent` to suppress Bun's command echo, including with JSON. Use commands from this directory.

## Find the smallest useful answer

Apps compose production and harness entry points. The root workspace globs also cover libs (features, platform services and tooling) and pkgs (reusable modules). A package's category and exports determine its role and entry points. Use the public subpath, e.g. `@libs/pong-shared-ts/pong-state`. Client, server, shared and harness edges are checked by workspace lint. Follow the existing import rules and explicit I/O declarations. Keep simulation changes deterministic. For specs see [BDD](BDD.md).

| Need | After `bun agent` |
| --- | --- |
| Workspace headers, declared workspace dependency counts and entry patterns | `map`, add `--verbose` for names |
| Exported modules, types and heritage | `map --path libs/pong-shared-ts` or `map --symbol PongState` |
| Declared users and requested version | `map --dep zod` (root catalog expanded) |
| Quick topic and tests | `context winsPointTarget --tests --docs` |
| Definition, documentation or inferred type | `symbol otherPongSide`, `signature otherPongSide` |
| References, direct call sites or implementations | `refs otherPongSide`, `callers otherPongSide`, `implementations Shape` |
| Literal module imports or declared exports | `imports libs/pong-shared-ts/src/pong-state.ts` or `exports` with that path |
| Local dependencies or reverse reachability | `deps libs/pong-shared-ts/src/pong-step.ts` or `impact` with that path |
| Candidate tests | `tests libs/pong-shared-ts/src/pong-state.ts --depth 1` |
| Review | `diff`, then `run -- git diff HEAD -- path` and inspect untracked additions |
| Environment and measurements | `doctor`, `stats`, `bench` |

Use `--path` to select a declaration, optionally with `Class.member` or `Outer.inner`. A duplicate returns candidates and exit 2. Use Serena for overloads, anonymous declarations, complex generics and reference-aware edits. For refs and callers the path scopes the definition. Add `--verbose` for use excerpts. Paths use one-based line and column.

Impact follows resolved static workspace and relative imports including types, re-exports and literal dynamic imports. d0 is the input and d1 a direct edge. The first two levels include declared exports. Owners show package crossings. Match manifest exports to verify external visibility. Unresolved aliases, computed imports, callbacks, ambient types, runtime registration and indirect calls can escape detection. A test path is a candidate, never coverage evidence. Context prioritizes exact declarations, then path and text matches. It previews eight declaration lines and follows the top file. Optional docs match root guides, top-level docs and feature specs.

## Fast and structural search

Use plain rg for a known, narrow lookup. The wrapper bounds broad output. Git ignores and .ignore skip caches, generated files, the lock and large audit assets. Inspect an excluded file explicitly, e.g. `rg -n -m 3 '"zod"' bun.lock`. Keep .ignore to simple names, suffix globs and directories for the CLI inventory.

```sh
bun agent search otherPongSide --path libs/pong-client-ts
bun agent search --ast 'function $F($$$ARGS) { $$$BODY }' --path libs/pong-shared-ts
bun agent search --ast 'class $C { $$$BODY }' --path pkgs
bun agent search --ast 'import { $$$ITEMS } from $M' --path libs/pong-shared-ts
bun agent search --ast 'export const $NAME = $VALUE' --path libs/pong-shared-ts
bun agent search --ast 'otherPongSide($SIDE)'
bun agent search --ast 'require($MODULE)' --path libs
bun agent search --ast 'Math.random()' --path libs/pong-shared-ts
ast-grep run -l ts -p 'oldApi($A)' -r 'newApi($A)' libs/pong-shared-ts
```

The last command previews a rewrite. Inspect matches before adding `--interactive`. Use lint for authoritative platform, private import and nondeterminism diagnostics. Search for actual legacy API names before migrating.

## Validation and output

Run `bun agent check --tests --path libs/pong-shared-ts/src/pong-variant.ts --depth 1` for inferred same-owner Bun tests or pass a test file. This shortcut bypasses custom test scripts. Use `check --path libs/pong-shared-ts` for owner tc, test and lint scripts where present. Unscoped `check` includes staged, unstaged and untracked changes, diff whitespace, changed TS Biome checks and root gates on root changes. Both paths refresh declared feature variants before testing. Owner checks stop on failure. Changes to shared configuration require wider validation. Use `check --full` for the repository release verifier.

For several independent release failures, `VERIFY_KEEP_GOING=1 bun verify` lets Turbo finish tasks whose prerequisites passed. Failed tasks still fail verification. Omit the variable to stop at the first failure.

Use `bun run deps:cycles` and `bun run deps:unused` for graph changes. The Knip gate compares .cache/architecture/unused.json with the findings inherited from main in libs/tools-harness-ts/knip-baseline.json. File, category, name and multiplicity must match. Line shifts are harmless. After fixing debt, run the gate and then `bun libs/tools-harness-ts/scripts/verify-knip.ts --prune` on its fresh report. Review the deletions. Package lint separately enforces unused dependencies. Run `bun test libs/tools-harness-ts/scripts/agent.test.ts` for the toolkit.

`run -- executable args...` uses argv directly. Use it with `git log -5 --oneline`, `git diff --stat`, `ls -1`, `bun pm ls`, builds, test commands and local CI log filters. Only run trusted commands. Pass no credentials. Common labeled secrets are masked in captured output. This cannot sanitize arbitrary logs. Never paste raw private output.

Defaults are 30 rows, 8,192 UTF-8 bytes, three graph hops and 120,000 ms per child (two hours for full verification). Override with `--limit`, zero-based `--offset`, `--bytes`, `--tokens` (four bytes each), `--depth`, `--timeout`. Raise bytes for oversized rows. `--json` returns code, total, offset, rows and optional note/more. `--verbose` retains routine lines with larger defaults. `--raw` bypasses pagination and redaction for child streams. Captured children have a 32 MiB buffer guard. Narrow the command or send raw output to a private local file. Avoid rerunning side effects to retrieve another page. Wrapped exit codes propagate. Timeout is 124, invalid requests 2, missing symbols 1.

## Integration and measurements

Serena already provides TypeScript navigation for configured clients. Prefer a warm server for repeated queries. Use Storybook MCP only with local Storybook on port 6006 for UI work. `bun run agents:sync` maintains existing client configurations. Clients without automatic discovery can read the root guide and the two workspace skills directly. No duplicate server, memory store, RTK installation or shell rewrite hook is required.

`stats` refreshes .cache/agent-imports.json. Source hashes, extractor code, Bun, TypeScript, root configs and lock data invalidate syntax entries. Paths, manifests and resolution are read live. Corrupt JSON rebuilds automatically. A local cold scan took 5.09 s and a warm scan 0.82 s. Warm scans still read sources. Use `bun agent inspect Name` when you need a signature, references and direct callers together. It builds one import graph and TypeScript program for all three. Each invocation sees fresh files and exits without a daemon.

## Optional local measurement

Add `--session task-1` to each command for one task, plus `--retry` on retries. Pick a unique opaque ID. Use `bun agent metrics --session task-1` to review or append `--outcome success` or `--outcome failure` once to close it. Supply provider totals at close if available via `--input-tokens N --cached-tokens N --output-tokens N --cost-micros N` (millionths of USD). Omit unknowns. `bun agent metrics` aggregates local tasks, counting failed spend in cost per success. Ignored .cache/agent-sessions contains numeric records and outcomes only. Command duration and output bytes exclude shell overhead, uninstrumented work and raw streams. Delete local records to reset.

`bench` compares 11 local Pong retrieval and validation probes with targeted shell commands. It checks selected markers and exit statuses. One warm run returned 7,699 → 5,451 bytes (29% less), 276 → 8,302 ms. The two semantic queries dominated latency. These are output proxies, with no model billing, retry or end-to-end task success telemetry.

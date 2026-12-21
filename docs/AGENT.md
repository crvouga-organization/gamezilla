# Local agent guide

## Setup

From the root use the Bun and ast-grep pins in mise.toml, Git and ripgrep on PATH.
Use `bun install --frozen-lockfile` for a configured workspace. Postinstall generates artifacts. On a fresh checkout without product identity, use the fixture below. Preserve existing identity files.

```sh
bun install --frozen-lockfile --ignore-scripts
test -f libs/product-identity/product-identity.json || PRODUCT_IDENTITY_MODE=fixture bun libs/tools-harness-ts/scripts/materialize-product-identity.ts --development
bun libs/tools-harness-ts/scripts/generate-brand-artifacts.ts
bun run task:tokens:generate
bun run task:i18n:compile
bun agent doctor
```

Use normal generation for app and release checks. No new hooks, keys or MCP setup needed. Run from the repo root. Use `bun run --silent agent` for clean JSON.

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

Use `rg` for known names. For structural matches use `bun agent search --ast 'function $F($$$ARGS) { $$$BODY }' --path libs`. Preview matches before editing. Lint is authoritative for import and platform rules.

## UI and Experience Coverage

Use `@pkgs/ui-semantic-client-ts` and [shared tokens](../pkgs/ui-root-shared-ts/src/design-tokens.json) for type, gaps, contrast, elevation and motion. Compose `Page`, `Directory` or `Edit` with one title, one primary action and a scrolling body. Confirm destructive work. Label fields, retain drafts and expose recovery inline. Dialogs contain Tab and return focus on close. Respect reduced motion.

Use `GameScreen` or `PuzzleScreen` with `GameBoardStage`. Fit both axes. Keep commands clear of cells and aim for 44 px targets. Pair colors with labels. Support keyboard play and announce turns once. Spectators can inspect without submitting.

Add a production story per distinct state with behavior checks. `bun run storybook:states --build --path libs/<lib>` lists every element no story draws and must report none missing. `bun run storybook:triage --build --images` ranks screens by published UX guidelines in under three minutes, reuses unchanged screens, and writes `.cache/ux-triage/triage.json` worst first. Rules in `UX_GATED_RULES` fail Stage 1. Name each `Action` purpose; a view has one `primary`. Heading levels follow from placement. Run `bun run experience:coverage --policy full` with configured identity. Use `bun pkgs/ui-quality-harness-ts/scripts/experience.ts --help` for inventory, single-key replay and pinned comparisons. Inspect Screens in `bun run walkthrough review`.

## Validation and output

Use `bun agent check --tests --path libs/pong-shared-ts/src/pong-variant.ts --depth 1` for inferred same-owner Bun tests or pass a test file. This bypasses custom test scripts. `check --path libs/pong-shared-ts` runs owner tc, test and lint scripts until failure. Both refresh declared feature variants. Unscoped `check` covers staged, unstaged and untracked changes, whitespace, changed TS formatting and root gates for root edits. Expand to `check --full` for shared configuration.

`VERIFY_KEEP_GOING=1 bun verify` finishes independent tasks after failures and still exits nonzero. Default release runs stop on failure. On Linux ARM64 set BUN_CHROME_PATH to an absolute path to local Chromium for browser and Storybook checks. Other Storybook platforms use the pinned mise renderer.

Use `bun run deps:cycles` and `bun run deps:unused` for graph changes. The Knip gate compares .cache/architecture/unused.json with the findings inherited from main in libs/tools-harness-ts/knip-baseline.json. File, category, name and multiplicity must match. Line shifts are harmless. After fixing debt, run the gate and then `bun libs/tools-harness-ts/scripts/verify-knip.ts --prune` on its fresh report. Review the deletions. Package lint separately enforces unused dependencies. Run `bun test libs/tools-harness-ts/scripts/agent.test.ts` for the toolkit.

`run -- executable args...` uses argv directly. Use it with `git log -5 --oneline`, `git diff --stat`, `ls -1`, `bun pm ls`, builds, test commands and local CI log filters. Only run trusted commands. Pass no credentials. Common labeled secrets are masked in captured output. This cannot sanitize arbitrary logs. Never paste raw private output.

Defaults are 30 rows, 8,192 UTF-8 bytes, three graph hops and 120,000 ms per child (two hours for full verification). Override with `--limit`, zero-based `--offset`, `--bytes`, `--tokens` (four bytes each), `--depth`, `--timeout`. Raise bytes for oversized rows. `--json` returns code, total, offset, rows and optional note/more. `--verbose` retains routine lines with larger defaults. `--raw` bypasses pagination and redaction for child streams. Captured children have a 32 MiB buffer guard. Narrow the command or send raw output to a private local file. Avoid rerunning side effects to retrieve another page. Wrapped exit codes propagate. Timeout is 124, invalid requests 2, missing symbols 1.

## Integration and measurements

Use Storybook MCP only with local Storybook on port 6006 for UI work. `bun run agents:sync` maintains existing client configurations. Clients without automatic discovery can read the root guide and the two workspace skills directly. No duplicate server, memory store, RTK installation or shell rewrite hook is required.

`stats` refreshes .cache/agent-imports.json. Source hashes, extractor code, Bun, TypeScript, root configs and lock data invalidate syntax entries. Paths, manifests and resolution are read live. Corrupt JSON rebuilds automatically. A local cold scan took 5.09 s and a warm scan 0.82 s. Warm scans still read sources. Use `bun agent inspect Name` when you need a signature, references and direct callers together. It builds one import graph and TypeScript program for all three. Each invocation sees fresh files and exits without a daemon.

## Optional local measurement

Add `--session task-1` to each command for one task, plus `--retry` on retries. Pick a unique opaque ID. Use `bun agent metrics --session task-1` to review or append `--outcome success` or `--outcome failure` once to close it. Supply provider totals at close if available via `--input-tokens N --cached-tokens N --output-tokens N --cost-micros N` (millionths of USD). Omit unknowns. `bun agent metrics` aggregates local tasks, counting failed spend in cost per success. Ignored .cache/agent-sessions contains numeric records and outcomes only. Command duration and output bytes exclude shell overhead, uninstrumented work and raw streams. Delete local records to reset.

`bench` compares 11 local Pong retrieval and validation probes with targeted shell commands. It checks selected markers and exit statuses. One warm run returned 7,699 → 5,451 bytes (29% less), 276 → 8,302 ms. The two semantic queries dominated latency. These are output proxies, with no model billing, retry or end-to-end task success telemetry.

# Local agent guide

## Setup

At root use mise’s Bun and ast-grep, Git and ripgrep.
[Refresh patched installs](ROOT_CLEANUP_PLAN.md) once.
Run `bun install --frozen-lockfile` to generate artifacts. Keep existing identity files. Without identity use this fixture.

```sh
bun install --frozen-lockfile --ignore-scripts
test -f product/brand/product-identity-shared-neutral/product-identity.json || PRODUCT_IDENTITY_MODE=fixture bun product/developer-tools/release-gate-harness/scripts/materialize-product-identity.ts --development
bun product/developer-tools/release-gate-harness/scripts/generate-brand-artifacts.ts
bun run task:tokens:generate
bun run task:i18n:compile
bun agent doctor
```

App and release checks use normal generation. No hook, key or MCP setup needed. Use `bun run --silent agent` for clean JSON.

## Find the smallest useful answer

Three roots: `apps/` (entry points), `product/<context>/` (plus `product/games/<game>/`) and `platform/<context>/` (product-agnostic). `platform` never imports `product`; a game imports no other game or `game-catalog`. Context folders hold `specs/` and layer packages (`-shared`, `-server`, `-client`, `-harness`); scope=root, name=directory and `category` matches the layer (`shared`, `server`, `client`, `harness`). Contexts and membership tests live in `platform/build/workspace-cli-harness/reorg/registry.json`. Use public subpaths (e.g. `@product/pong-shared/pong-state`), declared exports and explicit I/O declarations. Keep simulations deterministic. See [BDD](BDD.md).

| Need | After `bun agent` |
| --- | --- |
| Owner, local issue overlap and direct consumers | `scope --path product/games/pong/pong-shared` (also accepts a file) |
| Workspace headers, declared workspace dependency counts and entry patterns | `map`, add `--verbose` for names |
| Exported modules, types and heritage | `map --path product/games/pong/pong-shared` or `map --symbol PongState` |
| Declared users and requested version | `map --dep zod` (root catalog expanded) |
| Quick topic and tests | `context winsPointTarget --tests --docs` |
| Definition, documentation or inferred type | `symbol otherPongSide`, `signature otherPongSide` |
| References, direct call sites or implementations | `refs otherPongSide`, `callers otherPongSide`, `implementations Shape` |
| Literal module imports or declared exports | `imports product/games/pong/pong-shared/src/pong-state.ts` or `exports` with that path |
| Local dependencies or reverse reachability | `deps product/games/pong/pong-shared/src/pong-step.ts` or `impact` with that path |
| Candidate tests | `tests product/games/pong/pong-shared/src/pong-state.ts --depth 1` |
| Review | `diff`, then `run -- git diff HEAD -- path` and inspect untracked additions |
| Environment and measurements | `doctor`, `stats`, `bench` |

`scope` reads manifests and compares up to 16 local worktree tips on `factory/issue-N` or `t3/fix-issue-N-…` branches against their merge base with HEAD. Any committed change in the owner is a hint; branches may be stale, and uncommitted, other-branch and remote work are invisible. Check the issue or PR for a `claimed` lease before starting.

Use `--path` to select a declaration, optionally with `Class.member` or `Outer.inner`. A duplicate returns candidates and exit 2. Use Serena for overloads, anonymous declarations, complex generics and reference-aware edits. For refs and callers the path scopes the definition. Add `--verbose` for use excerpts. Paths use one-based line and column.

Impact follows static workspace and relative imports (types, re-exports, literal dynamic imports). d0 is input, d1 direct; the first two levels list exports and owners show package crossings. Verify external visibility against manifest exports. Dynamic/computed imports, callbacks, ambient types and runtime wiring can escape detection. Test paths are candidates, not coverage. Context prioritizes exact declarations, then path/text matches, previews eight lines and follows the top file; `--docs` matches root guides, top-level docs and feature specs.

## Fast and structural search

Use `rg` for known names. For structural matches use `bun agent search --ast 'function $F($$$ARGS) { $$$BODY }' --path product`. Preview matches before editing. Lint is authoritative for import, tier and layer rules.

## UI and Experience Coverage

Use `@platform/ui-semantic-client` and [shared tokens](../platform/ui/ui-shared/src/design-tokens.json) for type, gaps, contrast, elevation and motion. Compose `Page`, `Directory` or `Edit` with one title, a scrolling body and one main command in its slot (`decision`, `next`, `footer`). Confirm destructive work. Label fields, retain drafts and expose recovery inline. Dialogs trap Tab and return focus. Honor reduced motion.

Use `<Details purpose="help">` (?) for optional explanations. Keep warnings and errors visible.

Use `GameScreen` or `PuzzleScreen` with `GameBoardStage`. Fit both axes. Keep commands clear of cells and aim for 44 px targets. Pair colors with labels. Support keyboard play and announce turns once. Spectators only inspect.

Add a production story per distinct state with behavior checks. `bun run storybook:states --build --path product/<context>/<pkg>` lists undrawn UI; `bun run storybook:triage --build` ranks screens. Run `bun run experience:coverage --policy full` with configured identity. Use `bun product/developer-tools/ui-quality-harness/scripts/experience.ts --help` for replay and comparisons. Inspect Screens in `bun run walkthrough review`. Rivals: `bun run competitive help`.

## Validation and output

Use `bun agent check --tests --path product/games/pong/pong-shared/src/pong-variant.ts --depth 1` for inferred same-owner Bun tests or pass a test file. This bypasses custom test scripts. `check --path product/games/pong/pong-shared` runs owner tc, test and lint until failure. Both refresh declared feature variants. Unscoped `check` covers staged, unstaged and untracked changes, whitespace, changed TS formatting and root gates for root edits. After a shared contract edit run `types`. Expand to `check --full` for shared configuration.

Owner checks, fixes, `mise run check`, root lint and batch types queue across checkouts. Direct Biome and tsc run outside it. Preview Bun fixes with `bun agent fix --lint --path <pkg>`. Add `--write` to apply. See the [root tooling guide](ROOT_CLEANUP_PLAN.md).

`bun verify` stops on failure. With `VERIFY_KEEP_GOING=1` it finishes independent tasks and still exits nonzero. On Linux ARM64 set BUN_CHROME_PATH to an absolute path to local Chromium for browser and Storybook checks. Other hosts use the pinned mise renderer.

Use `bun run deps:cycles` and `bun run deps:unused` for graph changes. Knip compares `.cache/architecture/unused.json` with `platform/build/workspace-cli-harness/knip-baseline.json` (file, category, name, multiplicity; line shifts are harmless). After fixing debt, run the gate then `bun platform/build/workspace-cli-harness/scripts/verify-knip.ts --prune` and review deletions. Package lint checks unused deps. Run `bun test platform/build/workspace-cli-harness/scripts/agent.test.ts` for the toolkit.

`run -- executable args...` passes argv directly. Use trusted commands without credentials. Masking covers common labeled secrets only. Never paste raw private output.

Defaults: 30 rows, 8,192 UTF-8 bytes, depth 3, 120,000 ms/child (2 h for `--full`). Override via `--limit`, 0-based `--offset`, `--bytes`, `--tokens` (4 B each), `--depth`, `--timeout`. `--json` returns code, total, offset, rows, note/more; `--verbose` keeps routine lines; `--raw` bypasses pagination/redaction. Child capture caps at 32 MiB; narrow commands or write raw output to a private file, and don't rerun side effects to paginate. Exit codes propagate (timeout 124, invalid 2, missing symbol 1).

## Integration and measurements

[Client worker checklist](CLIENT_WORKERS.md)

Use Storybook MCP only for local UI work on port 6006. `bun run agents:sync` maintains client configs. Without discovery, read AGENTS.md and both workspace skills.

`stats` refreshes .cache/agent-imports.json. Source hashes, extractor code, Bun, TypeScript, root configs and lock data invalidate syntax entries. Corrupt JSON rebuilds automatically. Each run reads sources, paths, manifests and resolution live. `inspect Name` returns the signature, references and callers.

## Local metrics

Use `--session ID`, `--retry` and `bun agent metrics --session ID --outcome success` (or `failure`). Omit unknown provider totals. Delete .cache/agent-sessions to reset. `bench` compares Pong probes.

## Software factory

[factory.yml](../.github/workflows/factory.yml) turns `agent-ready` issues into pull requests, lands armed ones and wakes monitors. Its `clock` job waits on the `factory-clock` environment timer (keep it at 5 minutes), then starts the next sweep. A person reviews and arms factory PRs.

To enable `merge` and `worker`, put `FACTORY_GITHUB_TOKEN` (Contents, Issues, Pull requests and Workflows write) in the `factory` environment and set the variable `FACTORY_ENABLED=true`. Swap the model with `INFERENCE_PROTOCOL` (`chat-completions` or `ollama`), `INFERENCE_ENDPOINT`, `INFERENCE_MODEL` and secret `INFERENCE_TOKEN`. For a private model set `FACTORY_RUNNER` to a runner on its machine and use a loopback endpoint. Swap other parts through `defaults(host, {...})` in `factory-worker-cli.ts`. Work waits in GitHub during outages. Pause via `bun run factory`.

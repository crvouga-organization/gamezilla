# Local agent guide

## Delivery

Claim by assignment. Merge immediately. Verification closes issues.

[Optimistic CI/CD](OPTIMISTIC_CI_CD.md) · [Runbook](DELIVERY.md)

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

`scope` compares up to 16 local `fix/issue-N` or `t3/fix-issue-N-…` worktrees with HEAD at their merge base. Results cover committed changes only and can be stale. Check GitHub assignees and open PRs.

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

Local checks, fixes and batch types share a queue across checkouts. Direct Biome and tsc run outside it. Preview Bun fixes with `bun agent fix --lint --path <pkg>`. Add `--write` to apply. See [root tooling](ROOT_CLEANUP_PLAN.md).

`bun verify` stops on failure. With `VERIFY_KEEP_GOING=1` it finishes independent tasks and still exits nonzero. On Linux ARM64 set BUN_CHROME_PATH to an absolute path to local Chromium for browser and Storybook checks. Other hosts use the pinned mise renderer.

Run `bun run debt:check` to check every workspace for responsibility violations, unused code and runtime import cycles. Package lint reports each responsibility violation with a suggested repair. The Architecture scope checks the graph independently on main. Review `.cache/architecture/unused.json` for Knip findings. Run `bun test platform/build/workspace-cli-harness/scripts/agent.test.ts` for the toolkit.

`run -- executable args...` passes argv directly. Use trusted commands without credentials. Masking covers common labeled secrets only. Never paste raw private output.

Defaults: 30 rows, 8,192 UTF-8 bytes, depth 3, 120,000 ms/child (2 h for `--full`). Override via `--limit`, 0-based `--offset`, `--bytes`, `--tokens` (4 B each), `--depth`, `--timeout`. `--json` returns code, total, offset, rows, note/more; `--verbose` keeps routine lines; `--raw` bypasses pagination/redaction. Child capture caps at 32 MiB; narrow commands or write raw output to a private file, and don't rerun side effects to paginate. Exit codes propagate (timeout 124, invalid 2, missing symbol 1).

## Integration and measurements

[Client worker checklist](CLIENT_WORKERS.md) · [Cost and sync rules](COST_AND_SYNC.md)

Use Storybook MCP only for local UI work on port 6006. `bun run agents:sync` maintains client configs. Without discovery, read AGENTS.md and both workspace skills.

`stats` refreshes .cache/agent-imports.json. Source hashes, extractor code, Bun, TypeScript, root configs and lock data invalidate syntax entries. Corrupt JSON rebuilds. Each run reads sources, paths, manifests and resolution live. `inspect Name` returns the signature, references and callers.

## Optional local measurement

Add `--session task-1` to each command for one task, plus `--retry` on retries. Pick a unique opaque ID. Use `bun agent metrics --session task-1` to review or append `--outcome success` or `--outcome failure` once to close it. Supply provider totals at close if available via `--input-tokens N --cached-tokens N --output-tokens N --cost-micros N` (millionths of USD). Omit unknowns. `bun agent metrics` aggregates local tasks, counting failed spend in cost per success. Ignored .cache/agent-sessions holds only numbers and outcomes. Command duration and output bytes exclude shell overhead, uninstrumented work and raw streams. Delete records to reset.

`bench` compares Pong probes and shell commands by marker, exit, bytes and time. It excludes billing and task success.

## Production crash references

For a 32-character crash reference, use `bun obs trace ID --source prod` with an authorized archive environment. If the checkout lacks archive settings, use the production runner directly. Replace ID with the reference in `gh workflow run ops-diagnostics.yml --ref main -f traces_only=true -f trace_ids=ID`. Read the trace step in the resulting run. Keep credentials in Actions and keep personal data out of reports. A successful query without a match covers a bounded 24-hour search. Report it separately from a failed query.

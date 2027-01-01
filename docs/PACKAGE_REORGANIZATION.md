# Package reorganization plan

Status: final and ready to implement. Nothing in this plan has been carried out yet.

This plan describes the ideal layout, reasoned from first principles and from the measured dependency graph. It does not trade the end state off against the amount of work.

**The whole reorganization lands in one pull request. There is no rollback.** Once it merges, the new layout is the layout, and any problem is fixed forward.

## The layout in one paragraph

Entry points live in `apps/`. Product code lives in `product/<context>/`. Code that knows nothing about the product lives in `platform/<context>/`. Each context appears in exactly one of the two. A context folder holds its specs, its glossary and its packages, and each package is one layer of that context: shared, server, client or harness. `platform` never imports `product`. A package's scope is its root and its name is its directory, so an import tells you where the code is and which way it may depend.

## Principles

1. **A package is an enforced boundary.** It has a public surface, a dependency list and its own build cache. Use one only where a boundary must hold.
2. **A folder is for people.** Group by what someone goes looking for, and keep things that change together in one place: code, tests, specs and glossary.
3. **The top level shows the one rule that holds everywhere.** A reader should learn the dependency direction from the directory listing.
4. **Each thing has one home, and its name tells you where.**
5. **The layout matches the real dependency graph, not the one we wish we had.**

## What the dependency graph says

Measured from the declared dependencies in the 434 package manifests.

- **The tier boundary is real.** No `pkgs` package depends on a `libs` package: 0 of 254. In the other direction, 173 of 180 `libs` packages depend on `pkgs`.
- **The layer boundary is real and load-bearing.** If each context's `client`, `server`, `shared` and `harness` packages are merged into one unit, 43 product units collapse into a single dependency cycle. This holds with harness packages and dev dependencies excluded. The games, spaces, friends, profile, auth, puzzles and the app root all depend on each other across layers.
- **The context boundary in product code is not real.** That cycle means product contexts are not independent modules. They are one cluster that is acyclic only because it is sliced by layer.
- **Platform code is mostly independent.** The same merge leaves three small cycles there: sync-engine, observability, and feedback with ui-shell.

What follows from this:

- The tier is the top level, because it is the one boundary that holds everywhere.
- Layers stay as packages, because they keep the graph acyclic. "One package per context" is not available: Turbo cannot build a cyclic package graph.
- Context is a folder, not a package. It is how people find things, not a dependency rule.

The measurement shows that the cycle exists. It does not show how many imports it would take to break it.

## The rules

There are three dependency rules. Each one already holds in the measured graph, so each can be enforced from the first day.

1. **Tier.** `apps` may import `product` and `platform`. `product` may import `platform`. `platform` may import only `platform`.
2. **Layer.** The existing layer rules (`client`, `server`, `shared`, `harness`) apply everywhere.
3. **Games.** A game imports no other game and nothing in `game-catalog`. Today no game depends on another game, and none of the 89 product packages that games reach, with harness packages and dev dependencies included, imports a game.

There is no other context-to-context rule, because the graph cannot support one today.

### Tier belongs to the context

A context is wholly product or wholly platform. This replaces today's per-package tier, where one name such as billing covers both `libs/billing-*` and `pkgs/billing-*`.

- A context is **platform** only if none of its packages depend on a product package and nothing in it names a product concept.
- Otherwise it is **product**.
- **A name that is split across both tiers today is two contexts, not one.** If the `pkgs` half passes the platform test, it stays platform and takes its own name for the general capability it provides. The product half keeps the product name. Billing is the main case: the Stripe, Paddle and app-store adapters and the contract they implement depend on no product package, so they become `platform/payments`, and `product/billing` keeps what the product sells and who has access. `policy` beside `permissions`, `text-safety` beside `moderation` and `sign-in` beside `auth` follow the same rule.
- A package that sits in the wrong tier today moves. Product-specific packages in `pkgs`, such as the per-game boards and `feedback-*`, move to `product`. Product-agnostic packages in `libs`, such as `db-*` and `pubsub-*`, move to `platform` if they pass the test above.

## Naming standard

`apps`, `product` and `platform` are the model: a plain word, one meaning, and a clear test for what belongs inside. Every other name in the layout has to pass the same four tests.

1. **Guessable.** A newcomer can say what is inside from the name alone.
2. **One word, one meaning.** A word is not reused for a second concept anywhere in the repo.
3. **From the glossary.** A context folder is named by its id in `conformance.yaml`. A context that is not listed there is added to it or folded into one that is. Names are not invented in the file tree.
4. **A membership test.** It is possible to say why a package does or does not belong. A folder with no test is a catch-all and is not allowed. This rules out `shared`, `common`, `misc`, `utils` and `tools` as folder names.

### Roots and scopes

| Root | Scope | Membership test |
|---|---|---|
| `apps/` | `@apps` | It is deployed or launched. Nothing imports it. |
| `product/` | `@product` | It names a product concept or depends on something that does. |
| `platform/` | `@platform` | It would still make sense in a different product. |

### Package names

- **Name equals directory.** `@product/billing-server` lives at `product/billing/billing-server`.
- **Names keep the context prefix.** npm names allow one slash, so they must be flat and unique. The path repeats the context (`billing/billing-server`). That is the price of going from an import to a directory without a lookup.
- **TypeScript is the unmarked language.** The `-ts` suffix is dropped everywhere, including the apps. A package keeps a language suffix only when its `language` field is not `typescript`: `clock-shared` beside `clock-shared-swift`.
- **The layer suffix is the last word:** `-shared`, `-server`, `-client` or `-harness`.

| Today | Target directory | Target name |
|---|---|---|
| `libs/pong-client-ts` | `product/games/pong/pong-client` | `@product/pong-client` |
| `pkgs/chess-board-root-client-ts` | `product/games/chess/chess-board-client` | `@product/chess-board-client` |
| `libs/billing-server-ts` | `product/billing/billing-server` | `@product/billing-server` |
| `pkgs/billing-stripe-server-ts` | `platform/payments/payments-stripe-server` | `@platform/payments-stripe-server` |
| `pkgs/billing-root-shared-ts` | `platform/payments/payments-shared` | `@platform/payments-shared` |
| `pkgs/sql-client-postgres-server-ts` | `platform/sql/sql-client-postgres-server` | `@platform/sql-client-postgres-server` |
| `pkgs/clock-shared-swift` | `platform/std/clock-shared-swift` | `@platform/clock-shared-swift` |
| `libs/sub-shared-ts` | `product/app-shell/app-module-shared` | `@product/app-module-shared` |
| `libs/harness-ts` | `product/developer-tools/test-world-harness` | `@product/test-world-harness` |
| `pkgs/harness-root-shared-ts` | `platform/testing/test-runtime-shared` | `@platform/test-runtime-shared` |

### Names that fail the tests today

Each of these is fixed as part of this plan.

| Name today | Which test it fails | Fix |
|---|---|---|
| Category `isomorphic` beside suffix `-shared` | One meaning: two words for one layer, on 166 packages | The category value becomes `shared`. |
| `harness` | One meaning: it is a layer, an app (`apps/harness-ts`), a product library (`libs/harness-ts`) and a framework (`pkgs/harness-root-*`) | `harness` means only the layer. The app becomes `developer-console`, the library `test-world-harness` and the framework `test-runtime-shared`. |
| `-root` | One meaning: in `pkgs` it marks the base of a family (`auth-root` beside `auth-inhouse`, `sql-client-root` beside `sql-client-postgres`); in `libs` it marks the composition that depends on everything (`app-root`, `chess-root`) | The base of a family drops the word: `sql-client-root-shared` becomes `sql-client-shared`, beside `sql-client-postgres-shared`. `root` is kept only for composition. Where the bare name is already taken, one side is renamed in the registry. |
| `sub` (`sub-shared-ts`, `sub-client-ts`) | Guessable | Becomes `app-module`. It composes one context's tables, mutations, queries and topics into the app. |
| `apps/product-*` | One meaning: `product` is the tier root | The apps drop the prefix. See "App names". |
| `tools` (`tools-harness-ts`) | Membership test: it holds both generic workspace tooling and product knowledge | Split into `workspace-cli-harness` and `release-gate-harness`. |
| Context `games` beside folder `games/` | One meaning | The cross-game context becomes `play`. See below. |
| Context `runtime` | Guessable. Its glossary already calls it "App" | Becomes `app-shell`. |
| `kernel` for small utilities | One meaning: the glossary uses "shared kernel" for the vocabulary all contexts share | The utilities folder is `std`. |
| "platform pack" (`PlatformPacks`, `PLATFORM_PACK`, `seed-platform-packs.ts`) | One meaning: here "platform" means the product itself, the opposite of the `platform` root | Becomes "built-in pack": a puzzle pack that ships with the product. |

### Context names

**Product contexts** use their `conformance.yaml` id. Three ids change so that they pass the tests:

- **`play`** replaces `games`. It is what every game is built on: sessions, finding an opponent, puzzle attempts, the game menu, how-to-play and the shared game UI. A package belongs if a game may import it and it imports no game. `games/` then holds only the ten games. The 130 files in `specs/games/` move to `product/play/specs/` as one set.
- **`app-shell`** replaces `runtime`. It is what surrounds every feature: boot, settings, working offline and the composition of the app.
- **`chess-board`** folds into `games/chess`.

Eight contexts have packages or files today but no entry in `conformance.yaml`. Each is added:

| New context | What it holds |
|---|---|
| `game-catalog` | The packages that work across all the games and so import them: the set of game plugins, the catalog, and the scenario harnesses that span games. `games-shared`, `games-client` and `games-harness` become `game-plugins-shared`, `-client` and `-harness`, so that `games` means only the folder of games. |
| `shared-kernel` | The root glossary, which already calls itself "Shared kernel": the few terms every context uses. It holds specs only. |
| `notifications` | The notification packages. Six other contexts depend on them, so they are not part of any one of them. |
| `search` | The search screen and people search. `user-search-*` folds in here. |
| `permissions` | The product's access model: capabilities, quotas and who may do what. |
| `moderation` | The product's content rules: reserved names and refused terms. |
| `brand` | `product-brand` and `product-identity`. |
| `infrastructure` | The product's deployment, environments and alerting. |

`account-privacy-*` folds into `profile`, whose glossary already owns personal data, export and deletion.

`synthetic-population` is not in the layout. It is deprecated and due for removal, so its packages, its app and its specs are deleted, not moved.

There is no `scenarios` folder. Each `*-scenarios-harness` package moves into the context whose behavior it exercises, for example `membership-scenarios-harness` into `billing` and `space-scenarios-harness` into `spaces`.

**Platform contexts** each have a membership test:

| Folder | A package belongs if it… |
|---|---|
| `std` | would fit in a language's standard library: no I/O service and no domain. Assertions, async helpers, equality, ids, clock, cache. |
| `system` | wraps the host: file system, OS, git, HTTP, NDJSON streams. |
| `db` | defines or migrates a database schema or its indexes. |
| `sql` | runs SQL against an engine. |
| `kv`, `object-store`, `secrets` | implements that kind of store. |
| `policy` | evaluates roles, subjects and quotas without knowing what they protect. Today's `pkgs/permissions-shared-ts`. |
| `text-safety` | checks text for obscenity, unsafe links or unsafe Unicode without knowing the product's rules. Today's `pkgs/moderation-shared-ts` and `word-filter`. |
| `payments` | takes recurring payments through a payment provider without knowing what is being sold. Today's `pkgs/billing-*`. |
| `sign-in` | proves who a person is, with OAuth, email links and key verification, without knowing what the product does with an account. Today's `pkgs/auth-root-*` and `pkgs/auth-inhouse-*`. |
| `room`, `pubsub`, `sync-engine`, `matchmaking` | implements that protocol. These are `conformance.yaml` contexts. |
| `observability` | emits, collects or queries logs, traces and metrics. |
| `ui` | draws or styles without knowing a product screen. |
| `i18n`, `tts`, `sounds`, `device` | implements that capability. |
| `spec-languages` | parses or runs a specification language: Gherkin, DMN, OpenSLO, Quint, Alloy, conformance. |
| `testing` | is used only to write or run tests. |
| `build` | runs only at build or development time. |

`payments` holds the nine `pkgs/billing-*` packages under new names:

| Today | Target | What it is |
|---|---|---|
| `billing-root-shared-ts` | `payments-shared` | The contract every provider implements. |
| `billing-root-harness-ts` | `payments-harness` | The contract's test helpers. |
| `billing-providers-server-ts` | `payments-providers-server` | The list of providers. |
| `billing-stripe-shared-ts`, `-server-ts`, `-harness-ts` | `payments-stripe-shared`, `-server`, `-harness` | The Stripe provider. |
| `billing-paddle-shared-ts`, `-harness-ts` | `payments-paddle-shared`, `-harness` | The Paddle provider. |
| `billing-store-server-ts` | `payments-app-stores-server` | The Apple and Google store provider. `store` alone already means a data store in this repo. |

`payments` is chosen over `payment-gateway` because a gateway is the provider itself, such as Stripe. These packages are the product-agnostic side that talks to gateways.

These packages call a recurring payment a "membership" today, in file names such as `membership.ts` and `stripe-membership.ts`. Membership is a term in the billing glossary, so it fails the platform test. Inside `payments` it becomes "subscription", and `product/billing` maps a subscription to a membership.

`sign-in` holds the seven `pkgs/auth-*` packages. `auth-root-shared`, `-client` and `-harness` become `sign-in-shared`, `-client` and `-harness`. The four `auth-inhouse-*` packages become `sign-in-inhouse-*`. `product/auth` keeps the three `libs/auth-*` packages under their names.

### App names

An app is named by what it is. The `product-` prefix is dropped, because everything in `apps/` is the product.

| Today | Target | What it is |
|---|---|---|
| `apps/product-ts` | `apps/stack` | Composes the API and the client, runs the local stack and deploys the whole product. |
| `apps/product-api-ts` | `apps/api` | The server. |
| `apps/product-client-ts` | `apps/client` | The web and Capacitor client. |
| `apps/product-client-swift` | `apps/client-swift` | The Apple client. |
| `apps/harness-ts` | `apps/developer-console` | The developer console that boots the product in a test world. |
| `apps/review-harness-ts` | `apps/review-console` | The recording and review console. |
| `apps/synthetic-population-worker-ts` | deleted | Deprecated. |

### Name collisions

Three names exist in both `libs` and `pkgs`. Each pair is two different things, so each half takes the name that says what it is.

| Name today | `pkgs` half becomes | `libs` half becomes |
|---|---|---|
| `chess-rules-shared-ts` | `product/games/chess/chess-rules-shared`: the rules of chess (FEN, moves, variants) | `product/games/chess/chess-match-shared`: a chess game as the product plays and stores it |
| `permissions-shared-ts` | `platform/policy/policy-shared` | `product/permissions/permissions-shared` |
| `moderation-shared-ts` | `platform/text-safety/text-safety-shared` | `product/moderation/moderation-shared` |

Dropping `-root` can create more pairs. The registry check in phase 3 refuses duplicate names, so each one is found there. The default is to merge the pair. Where the two halves must stay apart because of a layer rule, the base keeps a qualifier that says what it is, for example `-contract-`.

### Names that do not change

This plan renames code: directories, package names, imports and symbols. It does not rename anything that is stored or addressed outside the repository, because that cannot be done by a refactoring tool and cannot be undone after the merge.

- Database tables, columns and migration names.
- Storage keys, object-store prefixes, pub/sub topics and room names.
- Telemetry names: metric, span and attribute names, SLO ids and alert names.
- URLs and routes.
- Deployed names: worker names, bindings such as `ROOM` and `PUBSUB_HUB`, class names in `wrangler.toml` migrations, bundle ids, store listings and secret names.
- Evidence already recorded: release history and past audit results keep the old names.

This applies to every rename in the plan, including "platform pack" to "built-in pack", `games` to `play`, `runtime` to `app-shell` and "membership" to "subscription" inside `payments`. Where a renamed symbol holds a stored value, the symbol changes and the value stays. The check in phase 6 compares every string that reaches a store, a topic or a telemetry call before and after the run, and the two lists must be equal.

### Repo tooling

`libs/tools-harness-ts` splits in two, because it fails the membership test for either tier on its own.

- `platform/build/workspace-cli-harness`: the `bun agent` commands, package lint, turbo and CI runners, formatting and naming checks. Every package's scripts call it, including platform packages, so it must be platform.
- `product/developer-tools/release-gate-harness`: conformance, goals, known-bug records, brand artifacts and the product identity checks.

## Target layout

Each context's tier and membership is confirmed when the context registry is written in phase 3.

```
apps/
  stack/                    composes api and client; runs and deploys the whole product
  api/  client/  client-swift/
  developer-console/  review-console/

product/
  play/                     what every game is built on: sessions, opponents, puzzle attempts, game UI
  games/                    games only; a game never imports another game
    chess/  pong/  hearts/  sokoban/  word-tiles/  battleship/
    connect-four/  light-cycles/  numberlink/  quoridor/
  game-catalog/             everything that imports all the games: plugins, catalog, cross-game scenarios
  puzzles/                  authoring: builder, draft, packs, publication
  auth/  billing/  friends/  profile/  spaces/  feedback/
  notifications/  search/  permissions/  moderation/
  app-shell/                boot, settings, offline, composition
  brand/  infrastructure/
  journeys/  observatory/
  developer-tools/
  shared-kernel/            the glossary every context shares; specs only

platform/
  std/  system/
  db/  sql/  kv/  object-store/  secrets/
  policy/  text-safety/  payments/  sign-in/
  room/  pubsub/  sync-engine/  matchmaking/
  observability/
  ui/  i18n/  tts/  sounds/  device/
  spec-languages/  testing/  build/
```

Inside a context folder:

```
product/billing/
  README.md                 one paragraph: what belongs here and what does not
  specs/                    features, decision tables, SLOs, glossary
  billing-shared/
  billing-server/
  billing-client/
  billing-harness/
  membership-scenarios-harness/

platform/payments/
  payments-shared/          the contract every provider implements
  payments-providers-server/
  payments-stripe-shared/  payments-stripe-server/  payments-stripe-harness/
  payments-paddle-shared/  payments-paddle-harness/
  payments-app-stores-server/
  payments-harness/
```

Every folder directly under `product/` and `platform/` is a context, except `product/games/`, whose folders are the games. Nothing else sits at those levels. Each context has a `README.md` that states its membership test. The first version is generated from the registry.

## Where specs go

The top-level `specs/` directory is removed.

- **Context specs.** `specs/<context>/` moves to the `specs/` folder of that context, for example `product/billing/specs/` or `platform/sync-engine/specs/`. The context glossary moves with it. Every move is one folder to one folder; no spec folder is split.
- **Renamed contexts.** `specs/games/` moves to `product/play/specs/`, `specs/runtime/` to `product/app-shell/specs/`, and `specs/chess-board/` into `product/games/chess/specs/`.
- **Product-wide files.** There is no `product/specs/` folder, because every folder under `product/` is a context. Each product-wide file goes to the context that owns it:

| File | Goes to | Why |
|---|---|---|
| `journeys.yaml` | `product/journeys/specs/` | It is the journeys context's own list. |
| root `ubiquitous-language.yml` | `product/shared-kernel/specs/` | It is the shared-kernel glossary. |
| `conformance.yaml`, `product.machine.json` | `product/developer-tools/specs/` | They are the release contract, read by the release gate and the spec tooling that live there. |

The list of contexts inside `conformance.yaml` is checked against the folder tree by a lint, so the tree and the file cannot disagree.

## What has to change

Counts are from the survey taken when this plan was written.

- **Packages:** 434 workspaces, 180 from `libs` and 254 from `pkgs`, move and are renamed, apart from the deprecated synthetic population packages, which are deleted. Six apps are renamed and one is deleted.
- **Specs:** 537 files move out of `specs/`.
- **Imports:** about 16,000 files import by package name. Every `@pkgs/*` import becomes `@platform/*` and every `@libs/*` import becomes `@product/*`, with the suffix and package renames applied in the same pass. This is done with refactoring tools in phase 6.
- **Spec references:** 507 files outside `specs/` point into it. The largest groups are 213 known-bug records under `libs/tools-harness-ts/goal/known-bugs`, 43 tooling scripts and 53 audit files under `docs/audits/bdd`.
- **Relative paths:** 458 package manifests, tsconfigs and turbo files use `../../` to reach the repo root.
- **Root config:** `biome.json`, `tsconfig.json`, `turbo.json`, `tsconfig.paths.json`, the root `package.json` scripts and 18 workflow files hard-code `libs/<name>` or `pkgs/<name>` paths, or one-level globs such as `libs/*-client-ts`.
- **Tier lints:** the Biome plugins `import-pkgs-tier.grit` and `no-zod-in-pkgs.grit`, and the `PACKAGE_TIER` check in `libs/tools-harness-ts/scripts/lint-package.ts`, read the tier from the old roots.
- **Glossary:** three context ids change and eight are added in `conformance.yaml`, in the glossaries that borrow from them and in `docs/BDD.md`.
- **"Platform pack":** the term appears in 39 files as identifiers, constants, file names and prose. None of them are spec files.
- **Names built in code:** 29 template strings build a package name, such as `` `@libs/${game}-` `` in `package-game-rules.ts`, and 9 tooling files hold rules keyed to name patterns. No rewrite tool sees these. Each is changed in phase 2 to read the workspace manifests.
- **Path-keyed data:** `libs/competitive-intelligence-harness-ts/knowledge/ours.json` has 1,078 lines holding code paths, 101 files under `docs/` hold paths, and the 213 known-bug records hold spec paths. These are data, so they are rewritten by a tool that parses them, not by text replace.
- **Ignore rules:** 14 lines of `.gitignore` are keyed to old paths, including the OpenTofu overrides under `libs/infra-shared-ts/tofu/`. A wrong line here would let a secret-bearing override file be committed, so the rewritten file is checked with `git check-ignore` for every path the old file ignored.
- **Path classifiers:** the commit-message checker (`git-sync-commit-message.ts`) treats `specs` as a root, and the factory-scope workflow classifies changes by path.
- **Native projects:** the Capacitor Android and iOS projects, the Xcode project, `Package.swift` and `mobile.yml` hold app paths.
- **Agent and editor instructions:** `AGENTS.md`, `.agents/skills`, `.vscode`, `t3.json` and `opencode.json` name old paths.
- **Synthetic population:** its packages, app and specs are deleted. The observatory glossary borrows terms from it, so those terms move into the observatory glossary first.
- **Name collisions:** `chess-rules-shared-ts`, `moderation-shared-ts` and `permissions-shared-ts` each exist in both `libs` and `pkgs`. Dropping `-root` adds more, for example `chess-board-root` beside `chess-board-core`. Each pair is merged or one side renamed.

## Refactoring tools

Every move and rename in this plan is done by a tool. A person writes the registry and reviews the result; a person does not edit paths or imports.

### Rules

1. **The registry is the only input.** It maps each old path and old name to its new one. Every tool reads it, so two tools cannot disagree.
2. **No hand edit where a tool exists.** If a tool gets something wrong, the tool is fixed and rerun. A hand fix is lost the next time the tool runs.
3. **Derived files are regenerated, not edited.** If a generator writes a file, rerun the generator.
4. **Dry run first.** Every tool has a check mode that prints what it would change. The write mode runs only after the check output has been reviewed.
5. **Rerunning changes nothing.** A tool that produces a diff on its second run is not finished.
6. **New tooling is tested like the existing tooling.** Each extension gets fixture tests beside `verify-naming.test.ts` and `refactor-cli.test.ts` before it is run on the repo.

### What is available

These are in the repo or pinned in `mise.toml` today.

| Tool | What it does | Used for |
|---|---|---|
| `bun run naming:fix` (`scripts/fix-naming.ts`, with `naming/rename-plan.ts`, `rewrite-references.ts`, `workspace-resolver.ts`) | Plans path renames, refuses on collisions, moves files through a staging folder, rewrites references across every tracked text file by resolving workspace aliases, updates the git index and formats with Biome. Reports each edit as resolved, heuristic or needing a person. | The engine for every move and for package renames. Today its plan comes from the naming rules; it is extended to take the registry as an explicit map and to rewrite package names as well as paths. |
| `bun agent fix` (`scripts/refactor-cli.ts`) | Runs deterministic refactoring passes on the TypeScript syntax tree, with `--check` and `--write`. | Hosts the new module-specifier pass, so the scope rename uses the same check and write modes as the existing passes. |
| ast-grep 0.51 (`bun agent search --ast`, `sg`) | Matches and rewrites code by syntax. | Finds every module specifier form before the rename, and proves none are left after it. Also covers Swift sources. |
| Serena 2.1 | Renames symbols and files through the language server and follows their references. | Exploring a rename and checking its result. The renames themselves run through the scripted symbol-rename pass below, because a rename done interactively cannot be rerun when the branch is regenerated. |
| `bun agent scope`, `impact`, `imports`, `exports`, `deps`, `refs` | Reports owners, consumers and reachability. | Sizing each context before it moves, and confirming its consumers still resolve after. |
| `scripts/workspace-package-import-graph.ts` | Builds the package import graph. | Proving that `platform` does not depend on `product`. |
| `scripts/src-task-edges.ts` | Derives each package's turbo `dependsOn` from its imports. | Regenerating every per-package `turbo.json`. |
| `bun run cache:sync`, `agents:sync`, `sync-workspace-lifecycle.ts`, `write-generated.ts` | Regenerate derived config and catalogs. | Run after every move so no generated file is edited by hand. |
| `sort-package-json`, syncpack | Normalise manifests and check workspace dependency ranges. | Run after manifests are rewritten. |
| Biome | Formats and sorts imports. | The scope change reorders imports, because `@platform` and `@product` sort differently from `@libs` and `@pkgs`. Biome applies the new order. |
| Knip, `bun run deps:cycles`, `deps:unused` | Find unused files and dependencies, and cycles. | Catching anything a move orphaned. |
| `bun agent types`, `bun run lint:naming`, `bun agent check`, `bun verify` | Type check, naming check, owner checks and release validation. | The gates after each run. |
| Git rename detection | `naming:fix` restages each moved file, and git records it as a rename when the content is mostly unchanged. | Keeping history and blame. The first rehearsal confirms it with `git log --follow`. |

### What has to be built

Where no existing tool does a job deterministically, a tool is built for it. Tools 1 to 10 are made in phase 2 and tested before the first rehearsal. Tool 11 is needed only after the merge and is built then. Each has a check mode, a write mode and fixture tests.

| # | Tool | What it does |
|---|---|---|
| 1 | Registry and its validator | The registry is a data file with one row per package: old path, old name, new context, new tier, new name. The validator fails if a workspace on `main` has no row, a name or path is used twice, a name breaks the naming standard, the last word does not match the manifest layer, or the new assignment makes `platform` depend on `product` or a game depend on another game. |
| 2 | Registry input for `naming:fix` | `planRenames` accepts the registry as an explicit old-path to new-path map, so one command moves every package and spec folder. |
| 3 | Package-name rewriting | The reference rewriter maps old package names to new ones in manifests, turbo files, workflow filters and prose, with the same resolved, heuristic and manual report it gives for paths. |
| 4 | Module-specifier pass for `bun agent fix` | Rewrites import and export declarations, dynamic `import()`, `require`, `import.meta.resolve`, type-level `import('…')` and module names in test mocks, from the syntax tree. |
| 5 | Symbol-rename pass for `bun agent fix` | Reads a list of symbol and file renames and applies each through the TypeScript language service, which finds every reference. Used for "platform pack" to "built-in pack" and "membership" to "subscription" inside `payments`. |
| 6 | Data-record rewriter | Parses JSON, YAML and TSV records that hold paths or package names, rewrites the values from the registry and writes them back in the same format. Covers the known-bug records, `ours.json` and the audit evidence. |
| 7 | Config generators | Generate `tsconfig.paths.json`, the workspace globs, the per-package Biome and tsconfig lists, and each context's first `README.md` from the manifests and the registry. |
| 8 | Stored-name check | Lists every string literal that reaches a store, a topic, a route or a telemetry call. Run before and after; the lists must be equal. |
| 9 | Completeness check | One command that runs every check under "How to know it is complete" and prints a pass or fail for each. |
| 10 | `reorg` command | Runs "The order of a run" from start to finish from the registry, with `--check` and `--write`. The whole generated part of the branch is this one command. |
| 11 | Branch porter | Takes a patch made against the old layout and rewrites its paths and names from the registry, so that work in progress on other branches can be reapplied to the new `main`. |

The registry and the branch porter stay in the repository after the merge, until no old branch is left. Removing them is an ordinary later change.

### The order of a run

Every move and every rename runs in the same order. The `reorg` command runs all of it:

1. Check mode. Review the planned moves, the collisions and the edits marked heuristic or manual.
2. Move and rewrite with `naming:fix`.
3. Regenerate derived files.
4. Normalise manifests and format.
5. Run the gates.
6. Run the tool again. It must change nothing.

## One pull request, no rollback

The reorganization is one pull request to `main`: the tooling, the registry, every move, every rename and the lock-in lints. The old and new layouts never coexist on `main`.

### What that buys

- **No transition period.** There is never a mixed tree, so no tool has to understand both layouts at once.
- **One cold cache and one release**, not one per context.
- **Every file is rewritten once.** Paths and names change together, so a name always equals its directory.
- **One round of conflicts** for other branches.

### What it costs

- **Nobody can review the diff.** It touches nearly every file. Review covers the things a person wrote and the proof that the rest is correct. See "What is reviewed".
- **The pull request has to be green in one go**, on a cold cache, inside the verify time budget.
- **A problem after merge cannot be undone.** It is found before merge by rehearsal, or fixed forward after.

### The branch is reproducible

The branch holds two kinds of change, kept in separate commits:

- **Authored:** the tooling changes and their tests, the registry, the glossary edits, the hand-written fixes that the tier and naming rules require, the lock-in lints and the docs.
- **Generated:** everything the tools produce from the registry. Moves, renames, rewritten references, regenerated config, formatting.

Generated commits are never edited and never rebased. To bring the branch up to date with `main`, drop the generated commits, rebase the authored commits, and run the tools again. This is the only conflict strategy. It works because of the tool rules: the registry is the only input, and a rerun changes nothing.

The repository allows only squash merges, so `main` receives one commit. The split into authored and generated commits is for building and reviewing the branch, not for the history.

### What is reviewed

- The registry, line by line: every package's context, tier and final name.
- The tooling changes and their tests.
- The authored fixes.
- The reports from the final run: no collisions, no edits marked manual, and the list of edits marked heuristic.
- The checks under "How to know it is complete".
- A sample of the generated diff, chosen by the reviewer.

### Freeze

- Before the freeze, every open pull request is merged or closed. One was open when this plan was written.
- From the start of the freeze until the merge, nothing else merges to `main`. Scheduled jobs and agents that open pull requests are paused.
- The freeze starts before the last rehearsal, not after it, and should last about an hour. See "Execution".

### No rollback

- The pull request is not reverted. A revert would be the same size and would conflict with everything merged after it.
- A red Release after the merge outranks all other work, as it does today. Its cause is fixed in a new pull request against the new layout.
- The safety net is before the merge, not after it: the same tree is proven green twice, once on the lead's machine and once in CI, with no change to the tools or the registry between the two.

## How the work is divided

The work is done by one lead and many sub-agents. The lead owns the branch, the registry and the order of the phases. Sub-agents do the parallel work.

### What sub-agents may and may not do

- **A sub-agent produces authored work only:** a tool with its tests, registry rows, a fix to source that a rule requires, or a report. It never edits generated output. If generated output is wrong, the fix goes into a tool or the registry and the `reorg` command is rerun.
- **Each sub-agent works in its own worktree** and owns a named set of files. Two sub-agents never own the same file.
- **Every brief names this plan, the registry, the files the sub-agent owns and the check that proves it is done.** A sub-agent that needs a decision this plan does not contain stops and reports. It does not invent a name.
- **The check is a command, not an opinion.** A tool is done when its fixture tests pass and its second run changes nothing. Registry rows are done when the validator passes.
- **Builders do not review their own work.** Each review is done by a different sub-agent that is given the code and the plan, not the builder's summary.
- **All sub-agents use the pinned Bun**, and set `BUN_RUNTIME_TRANSPILER_CACHE_PATH=0` when a test fails oddly, because the Bun cache is shared between worktrees.

### Where sub-agents are used

| Phase | Parallel work | One sub-agent per | Proof |
|---|---|---|---|
| 2 | Build the tools | tool in "What has to be built" | Fixture tests; second run changes nothing |
| 2 | Make tooling location-agnostic | kind of hard-coded reference: template-string names, `../../` paths, one-level globs, workflow files, spec loaders, path classifiers | `bun agent check` on the changed owners; the old layout still passes every gate |
| 3 | Write registry rows | context: read its packages and propose context, tier and name for each | Registry validator |
| 3 | Review the registry | tier, reading every row against the membership tests | A list of rows that fail a test, or none |
| 3 | Authored fixes | package that must drop a product dependency to stay in `platform`, and name collision | Tier lint and type check |
| 4 | Triage a failed rehearsal | failing gate | A tool fix or a registry fix with a test that reproduces the failure |
| 4 | Hunt for missed references | kind of reference: workflows, native projects, docs, data records, agent instructions, ignore rules, strings built at run time | An old name found, or a query showing none |
| 4 | Build and launch the apps | app | The app starts and its smoke check passes |

### What is never divided

- The `reorg` command runs once, by the lead, on a clean tree. Sub-agents do not run it in write mode on the branch.
- The registry has one owner. Sub-agents propose rows, and the lead merges them.
- The final run in phases 5 to 7 is a single sequence with no parallel edits.

### Why tools first

Phase 2 is finished and reviewed before phase 4 starts. A sub-agent that edits paths by hand produces work that is lost on the next rerun and cannot be checked. A sub-agent that improves a tool produces work that is applied to all 434 packages at once and is checked by a test.

## Execution

The target is to finish inside one day, with `main` frozen for about one hour.

One hour for the whole job is not realistic. Eleven tools have to be written and tested, 434 packages have to be assigned, and every gate has to run on a cold cache at least twice. What can be held to about an hour is the freeze: the time between the last change to `main` and the merge.

The times below are estimates. Nothing in this section has been timed on the new layout. The first task of the day is to measure the loop, and the schedule is corrected from that number.

### What makes it fast

1. **Three tracks start at the same minute.** Building the tools, making the tooling location-agnostic and writing registry rows do not depend on each other. They depend only on the registry format, which is fixed below. No track waits for another.
2. **The registry format is fixed now.** One row per package: `oldPath`, `oldName`, `tier`, `context`, `game` (if any), `newName`, and `note` for a rename that is not the default. The new path is derived: `<tier>/<context>/<newName>`, or `product/games/<game>/<newName>`. Sub-agents can write rows before the validator exists.
3. **Default rows are generated, not written.** A script produces a first row for every package from its current name, root and `game` field: drop `-ts`, map `libs` to `product` and `pkgs` to `platform`, take the context from the name prefix. Sub-agents then correct only the rows where the default is wrong: tier changes, renames and collisions. Most of the 434 rows need no edit.
4. **A fast loop and a full loop.** The fast loop is the validator, `reorg --check`, `reorg --write`, install, type check, lint and the completeness check. It runs after every tool or registry fix. The full loop adds `bun verify` on a cold cache and runs only when the fast loop is green.
5. **Failures are fixed in parallel.** After each loop the lead groups the failures by cause and gives each cause to one sub-agent. The next loop starts when all of them report, not after each one.
6. **Only the lead runs whole-repository commands.** The machine has 32 cores and 60 GB of memory. Fifty sub-agents each running a full type check would stall it. A sub-agent runs its own fixture tests and the checks for the files it owns. Sub-agents that only read, such as the registry writers, can all run at once.
7. **CI is the second proof and warms the cache in the same run.** The rehearsal branch is pushed as a draft pull request. Its checks run on the hosted runners while the lead runs the full loop locally, and they fill the remote build cache for exactly the tree that will merge.
8. **The last rehearsal is the final run.** `main` is frozen first. The branch is regenerated on that frozen `main` and pushed. Because the generated part is reproducible and `main` cannot move, the tree that passes is the tree that merges. There is no separate final run to wait for.
9. **The Release must find a warm cache.** Verify PR takes about 5 minutes and Release about 3 minutes today, and the release jobs have timeouts of 3 to 5 minutes. On a cold cache they would fail. Before the merge, a Turbo dry run of the release tasks on the branch must report a cache hit for every task. If it does not, the missing tasks are run on the branch first.
10. **Nothing that can wait is on the critical path.** The branch porter is needed only after the merge, so it is built after the merge. The deploy to a non-production environment and the native app builds run at the same time as the full loop, not after it.

### Schedule

| When | What | Who | Done when |
|---|---|---|---|
| 0:00 to 0:20 | Measure the fast loop and the full loop on today's `main`. Generate the default registry rows. Write every sub-agent brief. Run the phase 1 spike on a scratch folder. | Lead, plus one sub-agent for the spike | Loop times are known; the spike has a yes or no for each tool |
| 0:20 to 2:30 | **Track A:** build tools 1 to 10. **Track B:** make the tooling location-agnostic. **Track C:** correct the registry rows. All three at once. | About 10 sub-agents on A, 6 on B, 15 on C (one per family of contexts) | Each sub-agent's own check passes |
| 2:30 to 3:15 | Merge the three tracks into the branch. Review sub-agents read each tool and the registry. The validator passes. The old layout still passes every gate with the phase 2 changes applied. | Lead, plus about 6 review sub-agents | Validator green; gates green on the old layout |
| 3:15 to 3:45 | Pong rehearsal. | Lead | No edit left for a person; git shows renames |
| 3:45 to 7:00 | Whole-repository rehearsals on the fast loop, fixing failures in parallel, until it is green. Reference hunters run against each rehearsal tree. | Lead, plus one sub-agent per cause of failure and per kind of reference | Fast loop green; the hunters find nothing |
| 7:00 to 8:00 | Full loop locally. The draft pull request runs in CI at the same time. Native app builds and the non-production deploy run at the same time. | Lead, plus one sub-agent per app | Green in both places on the same tree |
| Freeze, about 1 hour | Close or merge open pull requests and pause scheduled jobs. Regenerate the branch on the frozen `main` and push. Run the fast loop locally while CI runs. Check the release tasks for cache hits. Merge. Watch the Release. | Lead, with the repository owner approving the merge | Release green |

The rehearsal loop is the part most likely to run long, because its length depends on how many failures each run finds. If the fast loop is still red at 7:00, the freeze does not start. The work continues the next day from the same branch, which costs nothing because the generated part is rebuilt from the tools.

### What decides the speed

- **How long one fast loop takes.** If it is 10 minutes, twenty rehearsals fit in the afternoon. If it is 40 minutes, five do. If the measured number is high, the loop is split: the lead runs the type check by tier, `platform` first, since `product` cannot pass until `platform` does.
- **How many edits the tools report as heuristic or manual.** Each one is a tool gap. The Pong rehearsal shows the number early.
- **Whether `main` moves.** Before the freeze, a change to `main` costs one regeneration. Inside the freeze it must not happen.

### One approval

The repository owner approves once: the merge. Everything before it is reversible, because it is a branch. The merge is not.

## Sequence

These are the phases of the one pull request, in dependency order. "Execution" says which of them run at the same time. Phases 1 to 4 are preparation and rehearsal. Phases 5 to 7 are what the `reorg` command and the final authored commits produce.

### 1. Spike

Confirm that Bun 1.5 workspaces, Turbo, Knip and the Vite workspace resolver:

- accept mixed depths, `product/*/*` together with `product/games/*/*`;
- ignore a `specs/` folder and a `README.md` that have no manifest.

If a tool rejects mixed depths, the layout does not change. The workspace list is then generated from the registry as one explicit glob per context, which every one of these tools accepts.

### 2. Make tooling location-agnostic

These are authored commits at the start of the branch. The moves cannot be generated until they are in place.

- Resolve packages from workspace manifests instead of path literals.
- Generate `tsconfig.paths.json` and the per-package Biome and tsconfig lists from the manifests.
- Replace `../../` in package scripts and tsconfigs with root-anchored paths.
- Replace one-level globs with globs that match the layer at any depth under any root. This covers the Biome layer rules, the CI path filters and tsbuildinfo globs, and the includes in `libs/tsconfig.json` and `pkgs/tsconfig.json`.
- Have the spec loaders find features through a context registry instead of a `specs/<context>` path.
- Replace every package name built from a template string or matched by a name pattern with a lookup in the workspace manifests.
- Make the commit-message checker and the factory-scope workflow classify by tier, context and layer from the manifests instead of by path.
- Move the borrowed synthetic-population terms into the observatory glossary, then delete the synthetic population packages, app and specs.
- Build and test the tools listed under "What has to be built".
- Replace the workspace globs with `apps/*`, `product/*/*`, `product/games/*/*` and `platform/*/*` as part of the move.

### 3. Write the context registry

The registry is the single list of names. Nothing moves until it is complete.

- List every context with its tier and its membership test, and assign every package to one context.
- Give every package its final name, applying the naming standard. Record each rename.
- Rename the three context ids in `conformance.yaml` and the glossaries.
- Apply the tier test. Record each package that changes tier.
- Make the tier lints read the registry instead of the old roots, and prove that `platform` has no dependency on `product` under the new assignment.
- Resolve every name collision.
- Run the registry validator. It must pass before any rehearsal.

A package added to `main` while the branch is open has no row, so the validator fails on the next rebase until its row is written. Nothing can be left behind in the old roots.

This step is where the design is checked against reality. If a context that should be platform depends on product, either the dependency is removed or the context is product. If a package fits no context's membership test, the registry is wrong, not the package.

### 4. Rehearse

Rehearsal runs the whole generated part on a scratch copy of the branch. Nothing from a rehearsal is kept except fixes to the tools and the registry. The one exception is the last rehearsal, run on a frozen `main`: if it is green, it is the final run.

**First, Pong alone.** Move the Pong packages and the Pong spec folder into `product/games/pong/`. This is the cheapest test of the tools:

- The move is one `naming:fix` run from the registry, following "The order of a run".
- Count the edits reported as heuristic and manual. Each one is either a tool gap to close or a reference that is not a path. The target is none left for a person.
- Use `bun agent impact` on the moved packages to list their consumers, and confirm each still resolves.
- Confirm git records the moved files as renames, and that `git log --follow` shows their history.

**Then the whole repository.** Run phases 5 to 7 end to end from a fresh `main`:

- Run every gate, including `bun verify`, on a cold cache. Record how long each verify shard takes. If a shard would exceed its deadline, raise the budget for this pull request or warm the remote cache from the rehearsal branch before the final run.
- Build and launch each app, including the Capacitor and Swift clients, because their projects hold paths that no rewrite tool covers.
- Deploy the rehearsal branch to a non-production environment and run the health checks.
- Repeat until the same tree is green on the lead's machine and in CI with no change to the tools or the registry between the two.

### 5. Move everything

One `naming:fix` run from the registry moves every package from both old roots, and every spec folder, to its final directory. This is a generated commit.

If a move needs a hand edit, the edit goes into the tool or into an authored commit before it.

### 6. Rename scopes, packages and apps

Every import of `@pkgs/*` becomes `@platform/*` and every import of `@libs/*` becomes `@product/*`. The same pass applies the other renames, so each file is rewritten once.

**What is renamed**

- the scopes: `@pkgs/…` to `@platform/…` and `@libs/…` to `@product/…`;
- `-ts` is dropped from every package and app name;
- the renames recorded in phase 3, including `-root`, `sub`, the three `harness` names and the split of `tools-harness`;
- "platform pack" becomes "built-in pack" in identifiers, constants, file names and prose, so that `platform` means only the root;
- the category `isomorphic` becomes `shared`;
- the app directories, with their deploy config.

**The mapping comes from the registry, not from the old scope.** Most packages follow the default, but a package that changed tier in phase 3 does not, and a package whose context was renamed takes the new name: `@pkgs/billing-stripe-server-ts` becomes `@platform/payments-stripe-server`, `@pkgs/sokoban-board-client-ts` becomes `@product/sokoban-board-client`, and `@libs/db-server-ts` becomes `@platform/db-server` if it passes the tier test. The registry holds one line per package, old name to new name, and the tools read that table.

**Use refactoring tools, not search and replace.** A text replace of `@libs/` would rename packages to the wrong tier and would miss or damage references that are not plain imports. Each kind of reference has a tool, described in "Refactoring tools":

| What is rewritten | Tool |
|---|---|
| Module specifiers in code: imports, exports, dynamic `import()`, `require`, `import.meta.resolve`, type-level imports, test mocks | The module-specifier pass in `bun agent fix` |
| Package and app directories | `naming:fix` from the registry |
| `name`, `dependencies` and `devDependencies` in every `package.json`; root scripts; workflow `--filter` flags and path filters; Biome, Knip, Oxlint, Lingui and Vite config; docs, known-bug records and audit evidence | The package-name rewriting in `naming:fix` |
| Per-package `turbo.json` `dependsOn` | Regenerated by `src-task-edges.ts` |
| `tsconfig.paths.json` and the generated Biome and tsconfig lists | Regenerated by the phase 2 generators |
| `bun.lock` | Regenerated by an install |
| Symbols and files such as `PlatformPacks` and `seed-platform-packs.ts` | Serena |
| Import order | Biome |
| Swift package and project references | ast-grep for sources; `Package.swift` and the Xcode project are checked by a build |

ast-grep is the independent check: before the run it lists every form in which a package name appears in code, and after the run the same queries must find none of the old names.

**How to run it**

- It runs straight after phase 5, in the same final run. Paths and names change together.
- The run follows "The order of a run". The second run must change nothing.
- No source edits by hand in the generated commits. A fix that the tool cannot make goes into the tool or into an authored commit before them.
- Blame will show this commit on every moved line. See "After the merge".

**How to know it is complete**

- A search for `@libs/` and `@pkgs/` finds nothing outside this document and the release history.
- `bun install --frozen-lockfile` passes with the regenerated lockfile.
- Type checking, lint, the dependency cycle check and `bun verify` pass.
- Every package name equals its directory and every scope equals its tier root.
- The stored-name check shows the same list before and after.
- `git check-ignore` gives the same answer for every path the old `.gitignore` covered, mapped to its new location.
- Git records at least 99% of moved files as renames.

The completeness check runs all of these in one command.

### 7. Lock the layout in

- Move the product-wide spec files to their contexts.
- Delete `libs/`, `pkgs/` and `specs/`.
- Add lints:
  - every package is at `<tier>/<context>/<name>` or `product/games/<game>/<name>`;
  - every folder directly under `product/` and `platform/` is a context with a `README.md`, and the context list in `conformance.yaml` matches the tree;
  - a game imports no other game and nothing in `game-catalog`;
  - the scope matches the tier and the directory matches the name;
  - the last word of the name matches the manifest layer;
  - no language suffix unless `language` is not `typescript`;
  - `platform` does not depend on `product`.
- Update `AGENTS.md`, `.agents/skills`, `CONTRIBUTING.md`, `docs/AGENT.md`, `docs/BDD.md`, the editor and agent config files and the spec-ownership check.

### After the merge

These are not part of the pull request. They are the only follow-ups.

- Add the merge commit's hash to a new `.git-blame-ignore-revs` file.
- In every local checkout and worktree, delete the ignored leftovers under the old `libs/`, `pkgs/` and `specs/` folders (build output, caches, `node_modules`) and reinstall. Git does not remove ignored files when a folder moves.
- Reapply each work-in-progress branch with the branch porter.
- Refresh agent memory and saved instructions that name old paths.

## Risks

- **The pull request cannot be reviewed as a diff.** Correctness rests on the registry, the tools and the checks. A tool bug that the checks do not catch reaches `main`. Rehearsal and the independent ast-grep check are the defence.
- **One attempt has to be green.** A cold cache and the full gate set run on the largest change the repository has seen. The verify shard deadline is the likeliest failure. Phase 4 measures it before the final run.
- **No rollback.** A problem found after merge is fixed forward while `main` is red. Deploying a rehearsal to a non-production environment is what finds release problems early.
- **Drift during the freeze.** Anything merged to `main` between the final run and the merge forces a rerun. Keep the freeze short and enforced.
- **Tier reassignment exposes hidden coupling.** A package that moves to `platform` must drop any product dependency. Phase 3 finds these, and the fixes are authored commits.
- **Glossary renames reach beyond code.** `play`, `app-shell` and "subscription" change the words used in specs and docs. The glossaries, `docs/BDD.md` and the specs are updated in the same pull request, so the words and the folders never disagree.
- **Other branches and checkouts.** Every branch, worktree and agent session that predates the merge is stale. Each one is rebuilt on the new `main` by reapplying its change, not by resolving conflicts.
- **Path-keyed records.** The known-bug records and the audit evidence store spec paths as data. They need rewriting, not only moving.
- **Static tooling.** `bun agent` commands, Serena and the docs use paths such as `libs/pong-shared-ts` as examples and arguments. They must work on the new paths inside the same pull request.

## Decisions

Every decision in this plan is final. None waits on anyone. Where two options were close, the one that is cheaper to maintain was chosen: the one with fewer exceptions, fewer words with two meanings and more rules a lint can hold.

| Decision | Chosen | Why it is the maintainable choice |
|---|---|---|
| Roots | `apps`, `product`, `platform` | The directory listing states the one dependency rule that holds everywhere. |
| Context that games build on | `play` | Frees `games` to mean only the folder of games. |
| Packages that import all the games | `game-catalog` | Gives the games rule a line a lint can check. |
| Context around every feature | `app-shell` | Its glossary already calls it "App"; `runtime` said nothing. |
| Split names | The platform half takes its own name: `payments`, `sign-in`, `policy`, `text-safety` | A context has one tier, so the tier lint needs no per-package exceptions. |
| Recurring payment inside `payments` | "subscription" | Keeps a billing glossary term out of platform, so the platform test stays a plain word search. |
| Product-wide spec files | Each goes to its owning context; no `product/specs/` | Every folder under a root is a context, with no exception to remember. |
| New contexts | `notifications`, `search`, `permissions`, `moderation`, `brand`, `infrastructure`, `game-catalog`, `shared-kernel` | Every package has a home with a membership test; no catch-all folder. |
| Tests | Stay in each package's `tests/` folder | Keeps test files out of the exported `src/` surface and keeps the build cache keys as they are. |
| Stored and deployed names | Not renamed | They cannot be changed by a tool or undone after the merge. |
| Delivery | One pull request, no rollback | No period in which tools must understand two layouts. |

A name can still be changed before the final run by editing its registry row and rerunning. After the merge, a rename is an ordinary change made with the same tools.

## Not in this plan

- **Breaking the 43-unit product cycle** so that contexts become real boundaries. That is a design change to the product code, not a layout change. If it is done later, a context-to-context rule can be added and contexts could become single packages with layers as folders.
- **Moving tests next to source files.** Tests stay in each package's `tests/` folder. Every package exports `./src/*`, so a test file inside `src/` would become part of the package's public surface, and the build cache keys that exclude `tests/**` would have to be rebuilt around file names.
- **Moving `docs/audits` and `docs/competitive-intelligence` into contexts.** They are organized by audit, not by context, so they have no single owner to move to.
- **Renaming anything stored or deployed.** See "Names that do not change".

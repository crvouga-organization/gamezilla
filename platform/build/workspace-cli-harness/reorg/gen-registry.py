#!/usr/bin/env python3
"""Generate the reorg registry from the manifests plus explicit rules. Lead-owned."""
import json, os, re, sys, collections

ROOT = sys.argv[1] if len(sys.argv) > 1 else "."
OUT = os.path.join(ROOT, "platform/build/workspace-cli-harness/reorg/registry.json")
GAMES = ["battleship", "chess", "connect-four", "hearts", "light-cycles", "numberlink", "pong", "quoridor", "sokoban", "word-tiles"]

DELETED_PREFIXES = ("libs/synthetic-population-", "apps/synthetic-population-")

CONTEXTS = [
    # product
    ("play", "product", "A game may import it and it imports no game: sessions, finding an opponent, puzzle attempts, the game menu, how-to-play and the shared game UI.", "specs/play"),
    ("games", "product", "It is one of the games. A game never imports another game.", None),
    ("game-catalog", "product", "It works across all the games and so imports them: the set of game plugins, the catalog and the cross-game scenarios.", None),
    ("puzzles", "product", "It authors puzzles: builder, draft, packs and publication.", "product/puzzles/specs"),
    ("auth", "product", "It decides what an account is in this product and what a signed-in person may reach.", "product/auth/specs"),
    ("billing", "product", "It decides what the product sells and who has access to it.", "product/billing/specs"),
    ("friends", "product", "It is about people befriending each other.", "product/friends/specs"),
    ("profile", "product", "It is about a person's profile and their personal data, including export and deletion.", "product/profile/specs"),
    ("spaces", "product", "It is about spaces: the rooms people gather and play in.", "product/spaces/specs"),
    ("feedback", "product", "It collects, stores or shows feedback people send about the product.", "product/feedback/specs"),
    ("notifications", "product", "It tells a person that something happened in the product.", None),
    ("search", "product", "It finds people or things inside the product.", None),
    ("permissions", "product", "It states the product's access model: capabilities, quotas and who may do what.", None),
    ("moderation", "product", "It states the product's content rules: reserved names and refused terms.", None),
    ("app-shell", "product", "It surrounds every feature: boot, settings, working offline and the composition of the app.", "specs/app-shell"),
    ("brand", "product", "It states the product's name, identity and brand.", None),
    ("infrastructure", "product", "It deploys, configures or watches this product's environments.", None),
    ("journeys", "product", "It checks a critical journey through the whole product.", "product/journeys/specs"),
    ("observatory", "product", "It is the administration site for watching how people use the product.", "product/observatory/specs"),
    ("developer-tools", "product", "It is a tool for the people who build this product and it knows the product.", "product/developer-tools/specs"),
    ("shared-kernel", "product", "It is vocabulary every product context shares. Specs only.", None),
    # platform
    ("std", "platform", "It would fit in a language's standard library: no I/O service and no domain.", None),
    ("system", "platform", "It wraps the host: file system, OS, git, HTTP, the browser, NDJSON streams.", None),
    ("db", "platform", "It defines or migrates a database schema or its indexes.", "specs/db"),
    ("sql", "platform", "It runs SQL against an engine.", None),
    ("kv", "platform", "It implements a key-value store.", None),
    ("object-store", "platform", "It implements an object store.", None),
    ("secrets", "platform", "It stores, reads or protects secrets.", None),
    ("policy", "platform", "It evaluates roles, subjects and quotas without knowing what they protect.", None),
    ("text-safety", "platform", "It checks text for obscenity, unsafe links or unsafe Unicode without knowing a product's rules.", None),
    ("payments", "platform", "It takes recurring payments through a payment provider without knowing what is being sold.", None),
    ("sign-in", "platform", "It proves who a person is without knowing what a product does with an account.", None),
    ("room", "platform", "It implements the room protocol.", "platform/room/specs"),
    ("pubsub", "platform", "It implements the publish and subscribe protocol.", None),
    ("outbox", "platform", "It implements the transactional outbox.", None),
    ("sync-engine", "platform", "It implements the sync engine protocol.", "platform/sync-engine/specs"),
    ("matchmaking", "platform", "It implements the matchmaking protocol or the ratings it uses.", "platform/matchmaking/specs"),
    ("turn-game", "platform", "It implements the turn-based game protocol without knowing any particular game.", None),
    ("observability", "platform", "It emits, collects or queries logs, traces and metrics.", None),
    ("ui", "platform", "It draws or styles without knowing a product screen.", None),
    ("i18n", "platform", "It implements translation or locale-aware formatting.", None),
    ("tts", "platform", "It implements text to speech.", None),
    ("sounds", "platform", "It implements sound playback or generation.", None),
    ("device", "platform", "It implements a device capability.", None),
    ("spec-languages", "platform", "It parses or runs a specification language: Gherkin, DMN, OpenSLO, Quint, Alloy, conformance.", None),
    ("testing", "platform", "It is used only to write or run tests.", None),
    ("build", "platform", "It runs only at build or development time.", None),
]

# ---- explicit rows: old dir name (without root) -> (tier, context, newName or None=default)
P = "platform"; R = "product"
PKGS = {}
def pk(ctx, names, tier=P, rename=None):
    for n in names.split():
        PKGS[n] = (tier, ctx, (rename or {}).get(n))

pk("std", rename={"dialogue-root-shared": "response-rules-shared"}, names="assert-root-shared async-local-harness async-local-shared async-root-client async-root-shared attribute-shared cache-shared clock-client clock-shared-swift clock-shared equal-shared glob-match-shared keyword-shared message-shared dialogue-root-shared polyfill-shared ts-reset-shared uuid-client uuid-shared")
pk("system", rename={"http-client-client": "http-context-client"}, names="notification-adapter-shared fs-server os-server os-shared git-shared http-client-client http-client-shared ndjson-client ndjson-harness ndjson-server ndjson-shared browser-client browser-contract-harness browser-model-harness browser-root-shared")
pk("db", rename={"db-migrate-shared": "db-seed-shared"}, names="db-indexes-formal-harness db-indexes-postgres-harness db-indexes-postgres-shared db-indexes-root-harness db-indexes-root-shared db-indexes-sqlite-harness db-indexes-sqlite-shared db-migrate-shared db-schema-postgres-server db-schema-postgres-shared db-schema-root-harness db-schema-root-shared db-schema-sqlite-harness db-schema-sqlite-shared entity-store-harness entity-store-shared")
pk("sql", rename={"sql-client-root-client": "sql-context-client"}, names="database-url-policy-server database-url-policy-shared sql-cli-harness sql-cli-prod-server sql-cli-prod-shared sql-cli-shared sql-client-contract-harness sql-client-postgres-server sql-client-postgres-shared sql-client-root-client sql-client-root-harness sql-client-root-shared sql-client-sqlite-root-client sql-client-sqlite-root-server sql-client-sqlite-root-shared sql-client-sqlite-web-client sql-client-sqlite-web-server sql-client-sqlite-web-shared sql-root-harness sql-root-shared postgres-emulates-server postgres-local-shared postgres-sqlite-compat-shared")
pk("kv", "kv-postgres-harness kv-postgres-shared kv-root-client kv-root-shared kv-web-client")
pk("object-store", "object-store-node-fs-server object-store-node-fs-shared object-store-opfs-client object-store-opfs-shared object-store-root-client object-store-root-shared object-store-s3-server object-store-s3-shared s3-server")
pk("secrets", "secret-store-shared secret-string-harness secret-string-shared secrets-config-server secrets-config-shared secure-storage-root-client secure-storage-root-shared secure-storage-web-client")
pk("policy", "permissions-shared", rename={"permissions-shared": "policy-shared"})
pk("text-safety", "moderation-shared word-filter-shared", rename={"moderation-shared": "text-safety-shared"})
pk("payments", "billing-paddle-harness billing-paddle-shared billing-providers-server billing-root-harness billing-root-shared billing-store-server billing-stripe-harness billing-stripe-server billing-stripe-shared", rename={
    "billing-paddle-harness": "payments-paddle-harness", "billing-paddle-shared": "payments-paddle-shared", "billing-providers-server": "payments-providers-server",
    "billing-root-harness": "payments-harness", "billing-root-shared": "payments-shared", "billing-store-server": "payments-app-stores-server",
    "billing-stripe-harness": "payments-stripe-harness", "billing-stripe-server": "payments-stripe-server", "billing-stripe-shared": "payments-stripe-shared"})
pk("sign-in", "auth-inhouse-client auth-inhouse-harness auth-inhouse-server auth-inhouse-shared auth-root-client auth-root-harness auth-root-shared", rename={
    "auth-inhouse-client": "sign-in-inhouse-client", "auth-inhouse-harness": "sign-in-inhouse-harness", "auth-inhouse-server": "sign-in-inhouse-server", "auth-inhouse-shared": "sign-in-inhouse-shared",
    "auth-root-client": "sign-in-client", "auth-root-harness": "sign-in-harness", "auth-root-shared": "sign-in-shared"})
pk("room", "room-adapter-bun-harness room-adapter-bun-server room-adapter-durable-object-harness room-adapter-durable-object-server room-adapter-durable-object-shared room-adapter-memory-shared room-adapter-web-shared room-formal-harness room-root-client room-root-harness room-root-server room-root-shared collab-root-shared")
pk("pubsub", "pubsub-contract-harness pubsub-root-shared pubsub-websocket-harness pubsub-websocket-server pubsub-websocket-shared")
pk("outbox", "outbox-formal-harness outbox-harness outbox-shared")
pk("sync-engine", "sync-engine-client sync-engine-harness sync-engine-results-shared sync-engine-server sync-engine-shared sync-engine-snapshots-client")
pk("matchmaking", "matchmaking-formal-harness matchmaking-root-harness matchmaking-root-server matchmaking-root-shared matchmaking-sql-server matchmaking-sql-shared glicko2-shared")
pk("turn-game", "turn-game-shared")
pk("observability", "observability-archive-shared observability-cli-shared observability-mcp-shared observability-root-client observability-root-harness observability-root-server observability-root-shared observability-runtime-shared logger-client logger-shared layout-stability-shared")
pk("ui", "a11y-harness a11y-shared colors-shared design-system-client solid-context-client tailwind-harness tailwind-shared ui-catalog-client ui-devtools-client ui-devtools-shared ui-evidence-client ui-evidence-server ui-evidence-shared ui-recovery-client ui-root-client ui-root-shared ui-semantic-client ui-tools-server")
pk("i18n", "i18n-shared intl-format-client lingui-solid-client")
pk("tts", "tts-elevenlabs-shared tts-root-client tts-root-server tts-root-shared")
pk("sounds", "sounds-client sounds-shared")
pk("device", "device-capacitor-client device-client device-shared")
pk("spec-languages", "alloy-server alloy-shared conformance-server conformance-shared dmn-server dmn-shared gherkin-server gherkin-shared openslo-server openslo-shared quint-server quint-shared")
pk("testing", "bun-test-solid-client deterministic-scenario-shared exploratory-testing-shared regression-testing-harness harness-root-shared property-shared ui-testing-bun-webview-harness ui-testing-bun-webview-server ui-testing-bun-webview-shared ui-testing-root-shared ui-testing-solid-dom-client ui-testing-solid-dom-shared", rename={"harness-root-shared": "test-runtime-shared"})
pk("build", "dev-owner-server vite-exports-server resource-naming-shared")
# pkgs that are product
pk("developer-tools", "experience-harness experience-coverage-harness ui-audit-harness ui-quality-shared ui-quality-harness", tier=R)
pk("app-shell", "ui-records-client ui-semantic-client-swift vite-workspace-resolver-server", tier=R, rename={"vite-workspace-resolver-server": "app-shell-vite-server"})
pk("play", "turn-game-client tts-elevenlabs-server sounds-server", tier=R, rename={"tts-elevenlabs-server": "companion-audio-server", "sounds-server": "sounds-catalog-server"})
pk("infrastructure", "observability-cli-server", tier=R)
pk("play", "game-board-ui-client game-companion-client game-companion-shared game-sensory-client game-ui-client assistant-shared", tier=R, rename={"assistant-shared": "game-assistant-shared"})
pk("spaces", "space-ui-client collab-ui-client", tier=R)
pk("feedback", "feedback-client feedback-harness feedback-server feedback-shared", tier=R)
pk("app-shell", "ui-shell-client", tier=R)
pk("testing", "harness-console-shared", rename={"harness-console-shared": "test-console-shared"})
pk("developer-tools", "harness-console-client ui-root-harness", tier=R, rename={"ui-root-harness": "storybook-harness", "harness-console-client": "test-console-client", "harness-console-shared": "test-console-shared"})
pk("games", "battleship-board-client hearts-board-client quoridor-board-client sokoban-board-client chess-board-core-shared chess-board-root-client chess-board-root-harness chess-board-root-shared chess-companion-shared chess-rules-shared", tier=R, rename={
    "chess-board-root-client": "chess-board-client", "chess-board-root-harness": "chess-board-harness", "chess-board-root-shared": "chess-board-shared"})

LIBS = {}
def lb(ctx, names, tier=R, rename=None):
    for n in names.split():
        LIBS[n] = (tier, ctx, (rename or {}).get(n))

lb("profile", "account-privacy-client account-privacy-harness account-privacy-server account-privacy-shared profile-client profile-harness profile-shared")
lb("auth", "auth-client auth-server auth-shared")
lb("sign-in", "account-scenarios-harness", tier=P, rename={"account-scenarios-harness": "sign-in-scenarios-harness"})
lb("app-shell", "app-config-client app-config-server app-config-shared app-env-client app-root-client app-root-server app-root-shared runtime-client runtime-harness runtime-server runtime-shared sub-client sub-shared pubsub-server room-app-server room-app-shared browser-device-scenarios-harness command-scenarios-harness command-server-harness test-ids-shared", rename={
    "runtime-client": "app-shell-client", "runtime-harness": "app-shell-harness", "runtime-server": "app-shell-server", "runtime-shared": "app-shell-shared",
    "sub-client": "app-module-client", "sub-shared": "app-module-shared",
    "pubsub-server": "app-pubsub-server"})
lb("billing", "billing-client billing-harness billing-server billing-shared membership-scenarios-harness")
lb("friends", "friends-client friends-harness friends-server friends-shared")
lb("play", "game-matchmaking-client game-matchmaking-harness game-matchmaking-search-shared game-matchmaking-shared game-matchmaking-upkeep-shared game-menu-client game-puzzle-client game-puzzle-daily-shared game-puzzle-harness game-puzzle-shared game-session-client game-session-formal-harness game-session-harness game-session-server game-session-shared game-session-sub-shared game-simulation-protocol-shared game-simulation-shared how-to-play-client quick-play-client live-game-scenarios-harness", rename={
    "game-session-sub-shared": "game-session-app-module-shared"})
lb("game-catalog", "games-client games-harness games-shared game-scenarios-harness turn-game-scenarios-harness arcade-scenarios-harness match-scenarios-harness game-catalog-shared puzzle-models-harness puzzle-scenarios-harness", rename={"games-client": "game-plugins-client", "games-harness": "game-plugins-harness", "games-shared": "game-plugins-shared"})
lb("developer-tools", "harness competitive-intelligence-harness competitive-intelligence-shared exploratory-operations-harness exploratory-self-test-harness exploratory-testing-harness regression-corpus-harness scenario-catalog-harness scenario-player-harness walkthrough-harness ui-identity-harness web-dev-env-server release-gate-harness", rename={"harness": "test-world-harness"})
lb("build", "tools-harness srp-lint-harness", tier=P, rename={"tools-harness": "workspace-cli-harness"})
lb("testing", "service-scenarios-harness infrastructure-scenarios-harness exploratory-findings-server", tier=P, rename={"infrastructure-scenarios-harness": "storage-and-pubsub-scenarios-harness"})
lb("sql", "browser-database-scenarios-harness", tier=P)
lb("db", "storage-scenarios-harness", tier=P)
lb("infrastructure", "infra-cost-shared infra-report-shared infra-server infra-shared secrets-server secrets-shared db-server db-shared observability-server observability-shared", rename={"db-server": "infra-database-server", "db-shared": "infra-storage-shared", "observability-server": "infra-observability-server", "observability-shared": "infra-observability-shared", "secrets-server": "infra-secrets-server", "secrets-shared": "infra-secrets-shared"})
lb("journeys", "journey-scenarios-harness")
lb("moderation", "moderation-client moderation-shared")
lb("notifications", "notifications-client notifications-harness notifications-server notifications-shared")
lb("observatory", "observatory-actions-harness observatory-client observatory-harness observatory-server observatory-shared")
lb("permissions", "permissions-client permissions-harness permissions-server permissions-shared")
lb("brand", "product-brand-shared product-identity product-identity-shared", rename={"product-identity": "product-identity-shared-neutral"})
lb("puzzles", "puzzle-builder-client puzzle-draft-client puzzle-pack-builder-client puzzle-publication-client puzzle-workspace-client game-puzzle-catalogue-shared game-puzzle-server", rename={"game-puzzle-catalogue-shared": "puzzle-import-shared", "game-puzzle-server": "puzzle-catalogue-server"})
lb("search", "search-client search-harness search-shared user-search-client user-search-shared")
lb("spaces", "space-scenarios-harness realtime-scenarios-harness spaces-client spaces-device-shared spaces-harness spaces-server spaces-shared", rename={"realtime-scenarios-harness": "space-realtime-scenarios-harness"})
LIB_GAME_RENAMES = {"chess-rules-shared": "chess-match-shared"}

APPS = {"product-ts": "stack", "product-api-ts": "api", "product-client-ts": "client", "product-client-swift": "client-swift", "harness-ts": "developer-console", "review-harness-ts": "review-console"}

def strip_ts(d):
    return d[:-3] if d.endswith("-ts") else d

def drop_root(n):
    return n.replace("-root-", "-")

rows, apps, deleted, problems = [], [], [], []
manifests = {}
for root in ("apps", "libs", "pkgs"):
    for d in sorted(os.listdir(os.path.join(ROOT, root))):
        mp = os.path.join(ROOT, root, d, "package.json")
        if not os.path.exists(mp):
            continue
        m = json.load(open(mp))
        path = f"{root}/{d}"
        manifests[m["name"]] = (path, m)
        if path.startswith(DELETED_PREFIXES):
            deleted.append(path); continue
        if root == "apps":
            if d not in APPS: problems.append(f"no app row: {d}"); continue
            apps.append({"oldPath": path, "oldName": m["name"], "newName": APPS[d]}); continue
        base = strip_ts(d)
        game = m.get("game")
        table = PKGS if root == "pkgs" else LIBS
        if game and root == "libs":
            tier, ctx, new = R, "games", LIB_GAME_RENAMES.get(base)
            if base in table: problems.append(f"game package also in table: {path}")
        elif base in table:
            tier, ctx, new = table[base]
        else:
            problems.append(f"no row rule: {path}"); continue
        if game and ctx != "games": problems.append(f"game field but context {ctx}: {path}")
        if new is None:
            new = drop_root(base) if root == "pkgs" else base
        row = {"oldPath": path, "oldName": m["name"], "tier": tier, "context": ctx}
        if game: row["game"] = game
        row["newName"] = new
        default = base
        notes = []
        if (root == "pkgs") != (tier == P): notes.append("tier change")
        if new != default: notes.append(f"renamed from {default}")
        if notes: row["note"] = "; ".join(notes)
        rows.append(row)

for t in (PKGS, LIBS):
    root = "pkgs" if t is PKGS else "libs"
    for base in t:
        if not any(r["oldPath"] in (f"{root}/{base}-ts", f"{root}/{base}") for r in rows):
            problems.append(f"rule matches nothing: {root}/{base}")

contexts = []
for cid, tier, test, specs in CONTEXTS:
    contexts.append({"id": cid, "tier": tier, "test": test, "specsFrom": specs})
for g in GAMES:
    contexts.append({"id": g, "tier": "product", "test": f"It is part of the game {g}.", "specsFrom": f"specs/{g}", "game": True})

registry = {
    "contexts": contexts,
    "packages": rows,
    "apps": apps,
    "specFiles": [
        {"from": "product/journeys/specs/journeys.yaml", "to": "product/journeys/product/journeys/specs/journeys.yaml"},
        {"from": "product/shared-kernel/specs/ubiquitous-language.yml", "to": "product/shared-kernel/product/shared-kernel/specs/ubiquitous-language.yml"},
        {"from": "product/developer-tools/specs/conformance.yaml", "to": "product/developer-tools/product/developer-tools/specs/conformance.yaml"},
        {"from": "product/developer-tools/specs/product.machine.json", "to": "product/developer-tools/product/developer-tools/specs/product.machine.json"},
    ],
    "deleted": deleted,
    "removeAfterMove": ["libs/tsconfig.json", "pkgs/tsconfig.json"],
}

# ---- checks
def newpath(r):
    return f"product/games/{r['game']}/{r['newName']}" if r.get("game") else f"{r['tier']}/{r['context']}/{r['newName']}"
byname = {r["oldName"]: r for r in rows}
seen = collections.defaultdict(list)
for r in rows: seen[r["newName"]].append(r["oldPath"])
for n, ps in seen.items():
    if len(ps) > 1: problems.append(f"duplicate name {n}: {ps}")
ctxtier = {c["id"]: c["tier"] for c in contexts}
LAYER = {"isomorphic": "shared", "shared": "shared", "client": "client", "server": "server", "harness": "harness"}
tierviol, gameviol = [], []
appnames = {a["oldName"] for a in apps}
for r in rows:
    path, m = manifests[r["oldName"]]
    if ctxtier.get(r["context"]) != r["tier"]: problems.append(f"context tier mismatch {r['oldPath']} {r['context']}")
    layer = LAYER[m["category"]]; lang = m["language"]
    want = f"-{layer}" if lang == "typescript" else f"-{layer}-{lang}"
    if not r["newName"].endswith(want): problems.append(f"name/layer mismatch: {r['oldPath']} -> {r['newName']} (want …{want})")
    for kind in ("dependencies", "devDependencies", "peerDependencies"):
        for d in m.get(kind, {}):
            if d in appnames: problems.append(f"depends on app: {r['oldPath']} -> {d}")
            t = byname.get(d)
            if not t:
                if d.split("/")[0] in ("@libs", "@pkgs") : problems.append(f"dep on deleted/unknown {r['oldPath']} -> {d}")
                continue
            if r["tier"] == P and t["tier"] == R: tierviol.append(f"{newpath(r)} -> {newpath(t)} ({kind[:3]})")
            if r.get("game"):
                if t.get("game") and t["game"] != r["game"]: gameviol.append(f"{newpath(r)} -> {newpath(t)}")
                if t["context"] == "game-catalog": gameviol.append(f"{newpath(r)} -> {newpath(t)} ({kind[:3]})")
# play packages that import a game
playgame = []
for r in rows:
    if r["context"] == "play":
        path, m = manifests[r["oldName"]]
        for kind in ("dependencies", "devDependencies"):
            for d in m.get(kind, {}):
                t = byname.get(d)
                if t and (t.get("game") or t["context"] == "game-catalog"): playgame.append(f"{r['newName']} -> {t['newName']} ({kind[:3]})")

os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(registry, open(OUT, "w"), indent=2); open(OUT, "a").write("\n")
print(f"rows {len(rows)} apps {len(apps)} deleted {len(deleted)} contexts {len(contexts)}")
for title, items in (("PROBLEMS", problems), ("TIER VIOLATIONS", tierviol), ("GAME VIOLATIONS", gameviol), ("PLAY IMPORTS GAME/CATALOG", playgame)):
    print(f"\n{title} {len(items)}")
    for i in items[:80]: print("  ", i)

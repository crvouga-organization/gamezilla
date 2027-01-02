# Cost Roadmap Progress (4M MAU / 100M Monthly Matches)

Baseline: **`2027-01-v31`** (`#6182`) — **`$2,739.95/mo`** planned (`$27.24/M` public matches, single-node `PS_160` Postgres, 1 DO/match, 0% guests).
Target: **`~$660/mo`** (`$6.60/M` matches) across Wave 1 + Wave 2 while preserving single-node Postgres, Postgres matchmaking, IaC, two-release wire/storage rules, and zero weakening of anti-tampering guarantees.

## Guardrails & Held Items

- **Architecture:** Single-node PlanetScale Postgres (no 3-node HA, no D1); Postgres `SERIALIZABLE` matchmaking stays.
- **Safety:** Tampering always caught, honest player never loses anything, no unapproved mutations/deletions of existing production rows, protected workflow files untouched without approval.
- **Held pending user yes (do not merge):** `sync_engine_observability_events` 30d -> 7d retention cut; `ONLINE_MOVES_PER_SAVED_ROW` 80 -> 120 flip; folding `#6013`/`#6014` `prepare` step; `#5068`.

## Lever Tracker

| Phase | Lever | Target Delta (4M MAU) | Status | Owner | PR # | Local Measurement | Live Prod Verification | Credited Delta |
|---|---|---:|---|---|---|---|---|---:|
| 0A | Coalesce same-request mutation + outbox PubSub notices & filter mapped outbox tables | `-$29/mo` (part of `6 -> 2` notices) | Merged (prod deploy pending) | Coordinator | #6248 | `onlineMatch` notices `6 -> 5` (`user:bob` search+pair merged with `coversFromPushSeq`); outbox payloads `242 B -> 141 B`; DbC 0 violations | Pending | `$0` (calibrating in v32) |
| 0B | Fix `#6198` `chess_multiplayer_games` `NOTIFY_ONLY` regression via safe row-image projection + `coversFromPushSeq` `list-positions` range step | Recovers `+$600/mo` regression on `main` | Merging | Coordinator | Pending | `onlineMatch` requests `11 -> 6` (0 `user_games` refetches for both players); `#5867` & `#5868` exploratory replays PASS | Pending | `$0` |
| 0C | Trim `onlineMatch` Postgres egress (`stored-client-config` delta, `allocate-topic-push-seq` topic-only `RETURNING`, `idp_sessions`/outbox trims) | `-$55/mo` (`10.5 KB -> ~3–4 KB/seat`) | Partial (PR 1 merging) | Coordinator | Pending | `onlineMatch` egress `50,132 B -> 21,796 B` (`-3,180 B/match` below v31); next: trim `RETURNING *` nulls & `formulas` JSON | Pending | `$0` |
| 0D | Further hub notice trims (`5 -> 2/match`) | `-$88/mo` | Planned | Coordinator | — | Pending | Pending | `$0` |
| 1A | Telemetry DO elimination (`0.2` calls/req -> Analytics Engine / sampled) & idle DO storage cleanup | `-$45/mo` | Launching | Subagent 1A | — | Pending | Pending | `$0` |
| 1B | Verify & credit real DO awake time (`awakeMsPerCommand` -> `objectMsPerMessage` / `objectMsPerCall`) | `-$388/mo` | Launching | Subagent 1B/2A | — | Pending | Pending | `$0` |
| 2A | WS Mux to ~95% (`mux_session_ws`) + real Worker CPU calibration | `-$437/mo` | Launching | Subagent 1B/2A | — | Pending | Pending | `$0` |
| 2B | Signed Match Grant Tokens (direct WS connect/seed to Match Room DO, cut `roomCalls`) | `-$180/mo` | Launching | Subagent 2B | — | Pending | Pending | `$0` |
| 3A | Zero-DO-write clean-finish online matches (WS attachments + HMAC-sealed copies, room-signed final PGN) | `-$266/mo` | Queued (Wave B) | Subagent 3 | — | Pending | Pending | `$0` |
| 3B | Friend games 15 -> 120-ply grouping + `joinFriend` DO write trims (`<50M` free tier) | `-$107/mo` | Queued (Wave B) | Subagent 3 | — | Pending | Pending | `$0` |
| 4 | Hot/Cold history tiering to R2 (`>30d` compressed bundles, local-first SQLite) + monthly time-partitioning | `-$425/mo` | Queued (Wave B) | Subagent 4 | — | Pending | Pending | `$0` |
| 5 | WebRTC P2P (with DO fallback) for unrated casual & friend games (rated stays DO-authoritative) | `-$100–$170/mo` | Queued (Wave B) | Subagent 5 | — | Pending | Pending | `$0` |

## Shipped Log

- **2027-01-02 (`2027-01-v31` baseline):** `#6163`, `#6174`, `#6175`, `#6178`, `#6182` live and verified (`$2,739.95/mo` planned, single-node `PS_160`, 2-player Scholar's Mate E2E + cross-player `/profile/games` delivery passed).
- **2027-01-02 (`#6248`):** Coalesced same-request mutation+outbox PubSub notices (`onlineMatch` `6 -> 5`), filtered internal outbox/matchmaking tables from push payloads, created `docs/COST_ROADMAP_PROGRESS.md`.
- *(New shipped PRs appended here after merge and live production verification.)*

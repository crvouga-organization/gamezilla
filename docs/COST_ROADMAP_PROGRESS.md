# Cost Roadmap Progress (4M MAU / 100M Monthly Matches)

Baseline: **`2027-01-v31`** (`#6182`) — **`$2,739.95/mo`** planned (`$27.24/M` public matches, single-node `PS_160` Postgres, 1 DO/match, 0% guests).
Target: **`~$660/mo`** (`$6.60/M` matches) across Wave 1 + Wave 2 while preserving single-node Postgres, Postgres matchmaking, IaC, two-release wire/storage rules, and zero weakening of anti-tampering guarantees.

## Guardrails & Held Items

- **Architecture:** Single-node PlanetScale Postgres (no 3-node HA, no D1); Postgres `SERIALIZABLE` matchmaking stays. **Phase 4 R2 cold history extraction is HELD** to design/measurement until the user explicitly confirms reversing the "single Postgres, no cold blob storage" rule; Postgres monthly time-partitioning of ephemeral tables proceeds. **Phase 5 WebRTC** strictly follows `room-hides-direct-play.md` (hidden in `platform/room/`, one-way `direct -> server` handoff, rated room-authoritative, property/fault/TLA+/Lean verified before enabling). **Phase 3A** requires comparing `#5700`/`#6038` forced-reset loss before any rated change.
- **Safety:** Tampering always caught, honest player never loses anything, no unapproved mutations/deletions of existing production rows, protected workflow files untouched without approval.
- **Held pending user yes (do not merge):** `sync_engine_observability_events` 30d -> 7d retention cut; `ONLINE_MOVES_PER_SAVED_ROW` 80 -> 120 flip; folding `#6013`/`#6014` `prepare` step; `#5068`.

## Lever Tracker

| Phase | Lever | Target Delta (4M MAU) | Status | Owner | PR # | Local Measurement | Live Prod Verification | Credited Delta |
|---|---|---:|---|---|---|---|---|---:|
| 0A | Coalesce same-request mutation + outbox PubSub notices & filter mapped outbox tables | `-$29/mo` (part of `6 -> 2` notices) | Live & Verified | Coordinator | #6248 | `onlineMatch` notices `6 -> 5` (`user:bob` search+pair merged with `coversFromPushSeq`); outbox payloads `242 B -> 141 B`; DbC 0 violations | Passed (`4bee85c422`, 2-player Scholar's Mate + both `/profile/games`) | `$0` (calibrating in v32) |
| 0B | Fix `#6198` `chess_multiplayer_games` `NOTIFY_ONLY` regression via safe row-image projection + `coversFromPushSeq` `list-positions` range step | Recovers `+$600/mo` regression on `main` | Live & Verified | Coordinator | #6266 | `onlineMatch` requests `11 -> 6` (0 `user_games` refetches for both players); `#5867` & `#5868` exploratory replays PASS | Passed (`4bee85c422`, 2-player Scholar's Mate + Review 7/7 + both `/profile/games`) | `$0` |
| 0C | Trim `onlineMatch` Postgres egress (`stored-client-config` delta, `allocate-topic-push-seq` topic-only `RETURNING`, universal null-stripped `RETURNING *` + columnar multi-row reads) | `-$55/mo` (`10.5 KB -> ~3–4 KB/seat`) | Live & Verified | Coordinator | #6266, #6272, #6278 | `onlineMatch` egress `24,976 B -> 20,409 B` (`-4,567 B/match` below v31, `~8.4 KB/seat`); `openAfterPlay` `6,968 B -> 5,292 B` (`-24.1%`); `#6278` fixed real-Postgres `json_agg`/`json_build_object` CASE type match | Passed (`780295d7`, Smoke + Live Play + 2-player Scholar's Mate + Review 7/7 + both `/profile/games`) | `$0` |
| 0D | In-process self-hub publish short-circuit on `mux_session_ws` (`onlineMatch` hub DO RPCs `5 -> 2/match`, `puzzle` `0.8 -> 0`) | `-$88–$105/mo` | Implementing | Coordinator | — | Pending | Pending | `$0` |
| 1A | Telemetry DO elimination (`0.2` calls/req -> Analytics Engine / sampled) & idle DO storage cleanup | `-$45/mo` | In Progress | Subagent 1A | — | Running in isolated worktree | Pending | `$0` |
| 1B | Verify & credit real DO awake time (`awakeMsPerCommand` -> `objectMsPerMessage` / `objectMsPerCall`) | `-$388/mo` | Audited (collecting 7d) | Subagent 2A/1B | #6268 | RoomServer handler `4.17 ms/cmd` (`0.45 ms` chess), CF billed `30.38 ms/req`; PubSubHub `85.94 ms/req` blended with telemetry DO; hold crediting until 7d post-1A/2A | Read-only prod audit done | `$0` |
| 2A | WS Mux to ~95% (`mux_session_ws`) + real Worker CPU calibration | `-$437/mo` | Live & Verified | Subagent 2A/1B | #6268 | In-band server-verified `grants.refresh` (`grants.updated`/`grants.retry`), concurrent `auth.rebind` dedup, `obs.beat` bearer rotation; 197/197 tests, 0 DbC violations | Verified live (`probe-prod-mux-live.ts`: 0 WS reconnects, all `sync.q`/`sync.m` + `reserveOpponentSearchV1` `200` over WS) | `$0` |
| 2B | Signed Match Grant Tokens (direct WS connect/seed to Match Room DO, cut `roomCalls`) | `-$180/mo` | In Progress | Subagent 2B | — | Running final checks in isolated worktree | Pending | `$0` |
| 3A | Zero-DO-write clean-finish online matches (WS attachments + deterministic HKDF-sealed copies; **rated held** for user sign-off on Ply 1 + ~200ms final-move forced-reset window vs `#6038`) | `-$266/mo` | Held (awaiting user choice: casual-only vs casual+rated) | Coordinator | — | Exact `#5700`/`#6038` forced-reset diff sent to side chat | — | `$0` |
| 3B | Friend games 15 -> 120-ply grouping + `joinFriend` DO write trims (`<50M` included writes) | `-$107/mo` | In Progress | Subagent 3B | — | Running in isolated worktree | Pending | `$0` |
| 4A | Monthly Postgres time-partitioning on ephemeral/prunable tables (additive, `DROP PARTITION`, zero prod row mutation) | Vacuum/bloat + ops win | In Progress | Subagent 4A | — | Running in isolated worktree | Pending | `$0` |
| 4B | Hot/Cold history tiering to R2 (`>30d` bundles) — **HELD** pending user confirmation on single-Postgres rule | `-$425/mo` | Held (user check) | — | — | Design/measurement only until confirmed | — | `$0` |
| 5 | WebRTC P2P direct play for unrated casual & friend games (hidden in `platform/room/`, one-way handoff, rated stays DO-authoritative, TLA+/Lean verified, default OFF) | `-$100–$170/mo` | In Progress | Subagent 5 | — | Running in isolated worktree | Pending | `$0` |

## Shipped Log

- **2027-01-02 (`2027-01-v31` baseline):** `#6163`, `#6174`, `#6175`, `#6178`, `#6182` live and verified (`$2,739.95/mo` planned, single-node `PS_160`, 2-player Scholar's Mate E2E + cross-player `/profile/games` delivery passed).
- **2027-01-02 (`#6248`, `#6266`):** Live and verified (`4bee85c422`, 2-player Scholar's Mate E2E + Review 7/7 + `/profile/games` on both White and Black, 0 errors). `onlineMatch` notices `6 -> 5`, recovered `#6198` `+$600/mo` regression (`11 -> 6` requests, `50,132 B -> 21,796 B` egress, `#5867` & `#5868` replays pass).
- **2027-01-02 (`#6268`):** Phase 2A WS mux live & verified (`probe-prod-mux-live.ts`: 0 WS reconnects, all `sync.q`/`sync.m` + `reserveOpponentSearchV1` `200` over WS; 197/197 tests, 0 DbC violations) + Phase 1B prod telemetry audit recorded.
- **2027-01-02 (`#6272`, `#6278`):** Universal null-stripped `RETURNING *` / `SELECT *` + columnar multi-row reads live & verified (`780295d7`, Smoke + Live Play + 2-player Scholar's Mate + Review 7/7 + White & Black `/profile/games` reload, 0 errors). `#6278` fixed a real-Postgres `jsonb_agg` vs `json_build_object` CASE type mismatch masked by `EmulatesPostgres`; all SQL changes now verified against real Postgres 16 locally.
- *(New shipped PRs appended here after merge and live production verification.)*

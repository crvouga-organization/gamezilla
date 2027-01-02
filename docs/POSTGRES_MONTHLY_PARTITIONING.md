# Single-Node Postgres Monthly Range Partitioning (Phase 4A)

This document records the Phase 4A audit, architecture, real PostgreSQL 16/17 benchmark, and staged zero-downtime rollout plan for monthly time-partitioning of ephemeral/prunable tables on the application's single-node Postgres database.

> **Architecture guardrail:** Single-node PlanetScale Postgres remains the single source of truth (zero R2/blob cold storage extraction, zero multi-node HA). All partitioning primitives, policies, and maintenance hooks live in IaC/code. **Existing production tables and rows are never altered, migrated, or dropped automatically without explicit operator approval.**

## 1. Ephemeral / Prunable Table Audit

Every table pruned in `product/app-shell/app-root-server/src/history-pruning.ts` and `scheduled-outbox-round.ts` was audited against PostgreSQL declarative partitioning rules (most importantly: every `PRIMARY KEY` or `UNIQUE` index on a partitioned table must include the partition key):

| Table | Retention | Current Pruning Mechanism | Partition Strategy | Rollout Tier & Notes |
|---|---|---|---|---|
| `sync_engine_observability_events` | **30 days** (unchanged; 30d->7d held) | `DELETE ... WHERE created_at <= cutoff LIMIT 25` | `RANGE (created_at)` (`timestamp`), PK `(id, created_at)` | **Tier 1 (Primary target):** Append-only telemetry trail, zero non-PK unique constraints, zero FKs. Dropping whole expired months eliminates 100% of `DELETE` + `VACUUM` bloat while never shortening the 30-day retention floor. |
| `sync_engine_known_mutations` | **13 months** (`MONTHS_KNOWN`) | `DELETE ... WHERE id < oldestKept LIMIT 25` | `RANGE (id)` (`month_prefix`), PK `(id)` **unchanged** | **Tier 1 (Primary target):** Row IDs are already `YYYY-MM:<scope>[#n]`. Partition bounds `FROM ('YYYY-MM') TO ('YYYY-MM_next')` match `forgetOldestMonths` at the exact month boundary with single-column PK `(id)`. |
| `auth_issued_room_tickets` | 60s (`ROOM_TICKET_LIFETIME_MS`) | `DELETE ... WHERE expires_at <= cutoff LIMIT 25` | `RANGE (expires_at)` (`timestamp`), PK `(id, expires_at)` | **Tier 1/2:** Pure TTL table, zero non-PK unique constraints. Expiry is enforced at read time (`expires_at > now`), so retiring whole expired months is lossless. |
| `auth_consumed_room_tickets` | 60s (`ROOM_TICKET_LIFETIME_MS`) | `DELETE ... WHERE expires_at <= cutoff LIMIT 25` | `RANGE (expires_at)` (`timestamp`), PK `(id, expires_at)` | **Tier 1/2:** Same pure TTL shape as `auth_issued_room_tickets`. |
| `outbox_events` | 24h (`OUTBOX_RETENTION_MS`) + `reconciledMs` | `DELETE ... WHERE created_at <= cutoff AND ... NOT EXISTS (unsettled delivery) LIMIT 25` | `RANGE (created_at)` (`timestamp`), PK `(id, created_at)` | **Tier 2 (Guarded):** Partition retirement runs a transactional safety guard verifying zero rows in the expired partition have `available_at > cutoff` or unsettled `outbox_deliveries`, and cleans up settled `outbox_deliveries` for that partition before detaching. |
| `outbox_deliveries` | Tied to `outbox_events` | `DELETE ... WHERE event_id IN (...)` | **Not partitioned in Phase 4A** | Has `UNIQUE (event_id, consumer_id)` without `created_at`; Postgres forbids cross-partition unique indexes omitting the partition key. |
| `sync_engine_mutations_applied` | 7 days (`RECEIPT_KEPT_MS`) | `DELETE ... RETURNING` -> rollup into `sync_engine_known_mutations` | **Not blind-droppable** | Rows must be rolled up into `sync_engine_known_mutations` before deletion to preserve replay protection. |
| `matchmaking_requests` | 24h (`REQUESTS_KEPT_MS`) | Selective `DELETE` by `kind` (`prepare`/`withdraw` + tombstone `begin`) | **Not blind-droppable** | Selective per-`kind` retention plus `UNIQUE (owner_id, request_id)` without `created_at`. |
| `permissions_quota_ledger` | 100 days (`USED_ALLOWANCE_KEPT_MS`) | `DELETE ... WHERE consumed_at <= cutoff LIMIT 25` | **Not partitioned in Phase 4A** | Has `UNIQUE (owner_id, idempotency_key)` without `consumed_at`. |
| `friends_reports` | 7 days (conditional on `reviewed_at`) | Conditional `DELETE` | **Not blind-droppable** | Low volume, conditional on `reviewed_at`, plus 4-column `UNIQUE` without `created_at`. |
| `population_live_sessions` | Soft-deleted on heartbeat expiry | `UPDATE SET deleted_at = ...` | **Not applicable** | Mutable current-state presence table upserted on `UNIQUE (account_id, device_id)`, not a time-series log. |

## 2. Architecture (Additive, Two-Release-Safe)

1. **Closed Postgres DDL Emitter** (`platform/db/db-schema-postgres-shared/src/emit.ts`):
   - `emitCreatePartitionedTable`, `emitCreatePartitionedIndex`, `emitCreateMonthlyPartition`, `emitDetachMonthlyPartition`, `emitDropDetachedMonthlyPartition`, and `emitPartitionLockTimeout`.
   - Every detach/drop emitter enforces strict `${parent}_pYYYY_MM` naming and rejects arbitrary table names, parent table names, `DEFAULT` partitions, and invalid bounds before any SQL is emitted.
   - `FORBIDDEN_SERVER_DDL` and `db-schema` reconciliation guarantees remain untouched.
2. **Partition Calendar & Maintenance Engine** (`platform/db/db-schema-postgres-shared/src/monthly-partition-windows.ts` & `monthly-partitions.ts`):
   - `findPartitionedTables`: single batched `pg_class` lookup (`relkind = 'p'`); returns empty set cleanly on unpartitioned Postgres and SQLite.
   - `inspectMonthlyPartitionedTable`: parses both ISO and native PostgreSQL `pg_get_expr(child.relpartbound, child.oid)` range bounds and leaves non-monthly / `DEFAULT` partitions untouched (`window: null`).
   - `ensureMonthlyPartitions`: pre-creates `[currentMonth .. currentMonth + monthsAhead]` (default `monthsAhead = 2`, 60–90 day runway without `DEFAULT`-partition `ACCESS EXCLUSIVE` scan hazards) under `SET LOCAL lock_timeout = '3000ms'`.
   - `retireExpiredMonthlyPartitions`: detaches provably expired whole months (`endMs <= cutoffMs` or `upperBound <= cutoffPrefix`) via non-blocking `ALTER TABLE ... DETACH PARTITION ... CONCURRENTLY` (falling back to lock-timeout transactional detach if inside a transaction block), then `DROP TABLE IF EXISTS <child>`.
3. **Catalog Compatibility** (`platform/db/db-schema-postgres-shared/src/catalog.ts`):
   - `tableNamesSql` includes `c.relkind IN ('r', 'p') AND NOT c.relispartition` so partitioned parents are recognized as top-level tables while child partitions do not pollute `allTableNames`.
4. **Runtime & Deploy Wiring**:
   - `product/infrastructure/infra-storage-shared/src/ephemeral-partitions.ts`: single source of truth `EPHEMERAL_MONTHLY_PARTITION_POLICIES`.
   - `product/app-shell/app-shell-server/src/reconcile-postgres.ts`: calls `ensureMonthlyPartitionsForPolicies` during deploy reconciliation (1-query no-op when no tables are partitioned).
   - `product/app-shell/app-root-server/src/ephemeral-partitions.ts` & `history-pruning.ts`: `HistoryPruner` runs one batched partition check per scheduled maintenance minute; partitioned tables pre-create upcoming months and drop expired whole months with **zero row-by-row `DELETE`s**, while unpartitioned tables fall back seamlessly to existing bounded `DELETE` batches.

## 3. Local Real PostgreSQL 16.16 & 17.12 Benchmarks

Measured directly against real **PostgreSQL 16.16** (`postgres:16-alpine`) and **PostgreSQL 17.12** (`postgres:17-alpine`) using the exact `sync_engine_observability_events` schema (11 columns + 2 secondary indexes) with **100,000 expired rows** (Oct 2026) and **100,000 active rows** (Nov/Dec 2026):

### PostgreSQL 16.16 (`postgres:16-alpine`)

| Metric | Unpartitioned (`DELETE ... LIMIT 25` + `VACUUM ANALYZE`) | Monthly Partitioned (`ensureMonthlyPartitions` + `DETACH CONCURRENTLY` + `DROP TABLE`) | Improvement |
|---|---:|---:|---|
| Wall-clock time | **73,384.79 ms** (73,002.53 ms across 4,001 batches + 382.26 ms `VACUUM`) | **213.07 ms** (includes pre-creating 2 future months + concurrent detach + drop) | **344.4x faster** (O(1) vs O(N)) |
| WAL generated | **6,261,376 B** (5.97 MiB) | **68,048 B** (66.5 KiB) | **92.0x less WAL** |
| Dead tuples created (`n_dead_tup`) | **100,000** | **0** | **Zero `VACUUM` bloat** |
| Relation size before | 61.20 MB | 62.01 MB | — |
| Relation size after | **61.21 MB** (**0 B reclaimed** to OS without `VACUUM FULL`) | **29.86 MB** (**32.15 MB reclaimed immediately**) | **Immediate OS disk reclamation** |
| Live rows remaining | 100,000 | 100,000 | Lossless |

### PostgreSQL 17.12 (`postgres:17-alpine`)

| Metric | Unpartitioned (`DELETE ... LIMIT 25` + `VACUUM ANALYZE`) | Monthly Partitioned (`ensureMonthlyPartitions` + `DETACH CONCURRENTLY` + `DROP TABLE`) | Improvement |
|---|---:|---:|---|
| Wall-clock time | **7,037.47 ms** (6,761.25 ms across 4,001 batches + 276.22 ms `VACUUM`) | **24.98 ms** (includes pre-creating 2 future months + concurrent detach + drop) | **281.7x faster** (O(1) vs O(N)) |
| WAL generated | **6,008,784 B** (5.73 MiB) | **79,248 B** (77.4 KiB) | **75.8x less WAL** |
| Dead tuples created (`n_dead_tup`) | **100,000** | **0** | **Zero `VACUUM` bloat** |
| Relation size before | 64.44 MB | 65.25 MB | — |
| Relation size after | **64.45 MB** (**0 B reclaimed** to OS without `VACUUM FULL`) | **31.48 MB** (**33.77 MB reclaimed immediately**) | **Immediate OS disk reclamation** |
| Live rows remaining | 100,000 | 100,000 | Lossless |

At 4M MAU / 100M monthly matches (tens of millions of expired rows per month), row-by-row `DELETE` scales linearly in WAL, IOPS, and autovacuum overhead while monthly `DETACH CONCURRENTLY` + `DROP TABLE` remains O(1) (<250 ms, ~70 KiB WAL, zero dead tuples, immediate disk release).

## 4. Staged Zero-Downtime Rollout Plan (Operator-Approved Per Table)

No existing production table is altered in place by this PR. Converting a production table follows a strictly additive, operator-approved cutover:

### Stage 0 — Ship Partitioning Infrastructure (This PR)
- Deploy this PR to production.
- All existing tables remain `relkind = 'r'`. `reconcilePostgres` and `HistoryPruner` execute a single `pg_class` check and take zero DDL actions; existing row-by-row retention continues unchanged.

### Stage 1 — Operator-Approved Cutover (Recommended First Target: `sync_engine_observability_events`)
1. **Provision partitioned shadow table** (`sync_engine_observability_events_part`) using `createMonthlyPartitionedTable` with `created_at` monthly partitions covering `[currentMonth .. currentMonth + 3]` and matching secondary indexes (`mutation_id`, `created_at`), and grant runtime/delivery privileges matching the live table.
2. **Atomic swap under brief `lock_timeout = '3s'`** (single short metadata transaction — no bulk row copy required for append-only telemetry):
   - `ALTER TABLE sync_engine_observability_events RENAME TO sync_engine_observability_events_legacy_YYYYMMDD;`
   - `ALTER TABLE sync_engine_observability_events_part RENAME TO sync_engine_observability_events;`
   - Existing rows remain intact and queryable in `_legacy_YYYYMMDD` for the full 30-day retention window; zero data loss and zero long lock.
3. **Verify steady-state** (next scheduled minute 0 & deploy): confirm `HistoryPruner` logs `maintained monthly ephemeral partitions`, pre-creates `N+2` months, and executes zero `DELETE` statements on `sync_engine_observability_events`.
4. **Retire `_legacy_YYYYMMDD`** only after its full 30-day retention window elapses and operator approves dropping the frozen legacy table.

### Stage 2 — Second Target: `sync_engine_known_mutations`
- Because `sync_engine_known_mutations` uses `RANGE (id)` (`month_prefix`) with single-column PK `(id)`, its PK shape is already 100% compatible with `db-schema`.
- For cutover, create `sync_engine_known_mutations_part` with monthly partitions covering `[now - 13 months .. now + 2 months]`, backfill the active 13-month buckets in bounded batches (small table: at most 4 rows/device/month), catch up delta under a brief lock, and swap names.

### Stage 3 — Optional Tier 2 Targets (`auth_*_room_tickets`, `outbox_events`)
- Follow the same operator-approved shadow-table + brief atomic rename pattern (`outbox_events` requires ensuring all in-flight rows in `_legacy` finish draining before retiring `_legacy`).

export type EphemeralMonthlyPartitionTablePolicy = {
  readonly table:
    | 'sync_engine_observability_events'
    | 'outbox_events'
    | 'sync_engine_known_mutations'
    | 'auth_issued_room_tickets'
    | 'auth_consumed_room_tickets';
  readonly column: 'created_at' | 'id' | 'expires_at';
  readonly strategy: 'timestamp' | 'month_prefix';
  readonly monthsAhead: number;
};

/**
 * Single-node Postgres monthly range-partition policies for eligible ephemeral/prunable tables.
 *
 * Existing production tables are never altered in place: runtime maintenance and deploy
 * reconciliation inspect `pg_class.relkind = 'p'` and only pre-create or retire monthly
 * partitions for tables that have been explicitly provisioned or cut over as partitioned.
 */
export const EPHEMERAL_MONTHLY_PARTITION_POLICIES: readonly EphemeralMonthlyPartitionTablePolicy[] =
  [
    {
      table: 'sync_engine_observability_events',
      column: 'created_at',
      strategy: 'timestamp',
      monthsAhead: 2,
    },
    {
      table: 'outbox_events',
      column: 'created_at',
      strategy: 'timestamp',
      monthsAhead: 2,
    },
    {
      table: 'sync_engine_known_mutations',
      column: 'id',
      strategy: 'month_prefix',
      monthsAhead: 2,
    },
    {
      table: 'auth_issued_room_tickets',
      column: 'expires_at',
      strategy: 'timestamp',
      monthsAhead: 2,
    },
    {
      table: 'auth_consumed_room_tickets',
      column: 'expires_at',
      strategy: 'timestamp',
      monthsAhead: 2,
    },
  ] as const;
